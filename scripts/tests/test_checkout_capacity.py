import concurrent.futures
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'lanes'))
import checkout_capacity as permits
import checkout_recovery as recovery


class CheckoutCapacityDoctorTest(unittest.TestCase):
    @patch.object(permits, "enabled", return_value=True)
    @patch.object(permits, "_gem_inventory")
    def test_uses_gem_admission_inventory_and_preserves_unknown(self, inventory, enabled):
        inventory.return_value = {f"checkout-{number}" for number in range(permits.LIMIT + 1)}
        self.assertEqual(permits.observe_if_enabled(),
                         {"physical": permits.LIMIT + 1, "limit": permits.LIMIT, "held": True})
        inventory.side_effect = permits.CheckoutCapacityError("mount unavailable")
        self.assertIsNone(permits.observe_if_enabled())
        enabled.return_value = False
        inventory.reset_mock()
        self.assertIsNone(permits.observe_if_enabled())
        inventory.assert_not_called()

    def test_overflow_reuses_one_issue_and_only_clears_after_confirmed_recovery(self):
        from scripts.tests.test_doctor import FakeTracker, doctor, obs

        tracker = FakeTracker()
        key = "checkout-capacity-exceeded"
        state = {}

        def tick(at, count):
            capacity = None if count is None else {"physical": count, "limit": 10}
            observed = obs(now=at, checkoutCapacity=capacity)
            return doctor.reconcile(doctor.judge(observed, state), state, tracker, at)

        state = tick(1000, 10)
        self.assertNotIn(key, state["alerts"])
        state = tick(1060, 11)
        self.assertIn("11 mutable checkouts", state["alerts"][key])
        state = tick(1120, 12)
        self.assertIn("12 mutable checkouts", state["alerts"][key])
        state = tick(1180, 10)
        for at in (3000, 3060, 3120):
            state = tick(at, None)
        self.assertIn(key, state["alerts"])
        for at in (3180, 3240):
            state = tick(at, 10)
        self.assertEqual(tracker.closed, [])
        state = tick(5000, 10)
        self.assertEqual(tracker.closed, [f"id-{key}"])
        state = tick(5060, 11)
        self.assertEqual([opened_key for opened_key, _ in tracker.opened], [key])
        self.assertEqual([issue for issue, _ in tracker.reopened], [f"id-{key}"])


class CheckoutCapacityTest(unittest.TestCase):
    def setUp(self):
        self.scratch = tempfile.TemporaryDirectory()
        self.addCleanup(self.scratch.cleanup)
        self.root = Path(self.scratch.name).resolve()
        self.repo = self.root / 'repo'
        self.registered = set()
        self.alive = {10: 'original'}
        self.inventory = set()
        self.capacity = permits.Capacity(self.root / 'state', self.inventory.copy,
                                         self.alive.get, lambda _: self.registered)

    def reserve(self, index):
        self.capacity.reserve(self.repo, self.root / str(index), 10)

    def test_ten_slots_serialize_admission(self):
        def try_reserve(index):
            try:
                self.reserve(index)
                return True
            except permits.CheckoutCapacityError:
                return False
        with concurrent.futures.ThreadPoolExecutor(max_workers=12) as pool:
            self.assertEqual(sum(pool.map(try_reserve, range(12))), 10)

    def test_admission_reads_room_without_charging_a_permit(self):
        # JOV-17906: lanes read room before they claim; the read itself never reserves.
        self.assertEqual(self.capacity.admission()['admitted'], True)
        self.assertEqual(list((self.root / 'state').glob('*.json')), [])
        for index in range(9):
            self.reserve(index)
        free = self.capacity.admission()
        self.assertTrue(free['admitted'])
        self.reserve(9)
        held = self.capacity.admission()
        self.assertEqual((held['admitted'], held['reason']), (False, 'Gem checkout cap held: ten permits occupied'))
        self.assertNotEqual(free['token'], held['token'], 'a changed held set is visible to the caller')
        self.assertEqual(self.capacity.admission()['token'], held['token'], 'an unchanged held set reads the same')
        self.assertEqual(len(list((self.root / 'state').glob('*.json'))), 10)

    def test_admission_counts_legacy_directories_and_skips_dead_permits(self):
        self.inventory.update(map(str, range(1032)))
        refused = self.capacity.admission()
        self.assertEqual((refused['admitted'], refused['reason']), (False, 'Gem checkout cap held: 1032/10 directories'))
        self.inventory.clear()
        for index in range(10):
            self.reserve(index)
        del self.alive[10]
        self.assertTrue(self.capacity.admission()['admitted'], 'a dead, absent permit is room')
        self.assertEqual(len(list((self.root / 'state').glob('*.json'))), 10, 'reserve() alone reconciles permits')

    @patch.object(permits, 'enabled', return_value=True)
    @patch.object(permits, '_gem_inventory', side_effect=permits.CheckoutCapacityError('Gem checkout volumes are unavailable'))
    def test_unreadable_inventory_is_no_room(self, _inventory, _enabled):
        with patch.object(permits, 'state_root', return_value=self.root / 'state'):
            room = permits.admission()
        self.assertFalse(room['admitted'])
        self.assertIn('volumes are unavailable', room['reason'])

    def test_admission_off_gem_always_has_room(self):
        with patch.object(permits, 'enabled', return_value=False):
            self.assertEqual(permits.admission(), {'admitted': True, 'reason': None, 'token': None})

    def test_legacy_inventory_blocks_even_with_no_records(self):
        self.inventory.update(map(str, range(11)))
        with self.assertRaisesRegex(permits.CheckoutCapacityError, '11/10'):
            self.reserve(0)
        self.assertEqual(list((self.root / 'state').glob('*.json')), [])

    def test_crash_does_not_free_registered_checkout(self):
        for index in range(10):
            self.reserve(index)
        checkout = self.root / '0'
        checkout.mkdir()
        self.registered.add(str(checkout))
        self.alive[10] = 'reused-pid'
        self.assertFalse(self.capacity.release(self.repo, checkout))
        self.reserve(11)
        checkout.rmdir()
        self.assertFalse(self.capacity.release(self.repo, checkout))
        self.registered.clear()
        self.assertTrue(self.capacity.release(self.repo, checkout))

    def test_only_a_dead_worker_is_reconciled_once(self):
        self.reserve(0)
        worktree = self.root / '0'
        worktree.mkdir()
        self.alive[23] = 'reconciler'
        self.assertIsNone(self.capacity.adopt_interrupted(23))
        del self.alive[10]
        self.assertEqual(self.capacity.adopt_interrupted(23), (self.repo, worktree))
        self.assertIsNone(self.capacity.adopt_interrupted(23))

    def test_release_cache_requires_exact_private_lockfile_directory(self):
        lock = b'fixture lockfile'
        home = self.root / 'runner'
        path = home / 'jovie-release-dependencies' / hashlib.sha256(lock).hexdigest()
        path.mkdir(parents=True, mode=0o700)
        cache_lock = path / 'pnpm-lock.yaml'
        with patch.object(Path, 'home', return_value=home), patch.object(Path, 'is_mount', return_value=True):
            cache_lock.write_bytes(b'different lock')
            self.assertIsNone(permits.release_dependency_root(lock, volume=self.root))
            cache_lock.write_bytes(lock)
            self.assertEqual(permits.release_dependency_root(lock, volume=self.root), path)
            self.assertIsNone(permits.release_dependency_root(b'different lock', volume=self.root))
            path.chmod(0o755)
            self.assertIsNone(permits.release_dependency_root(lock, volume=self.root))


class CheckoutRecoveryTest(unittest.TestCase):
    def setUp(self):
        self.scratch = tempfile.TemporaryDirectory()
        self.addCleanup(self.scratch.cleanup)
        self.root = Path(self.scratch.name).resolve()
        self.repo = self.root / 'repo'
        self.repo.mkdir()
        recovery._git(self.repo, 'init', '-q')
        recovery._git(self.repo, 'config', 'user.email', 'fixture@example.invalid')
        recovery._git(self.repo, 'config', 'user.name', 'fixture')
        (self.repo / 'source').write_text('initial\n')
        recovery._git(self.repo, 'add', 'source')
        recovery._git(self.repo, 'commit', '-qm', 'base')
        recovery._git(self.repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
        self.checkout = self.root / 'job'
        recovery._git(self.repo, 'worktree', 'add', '-q', '--detach', str(self.checkout))
        self.destination = self.root / 'recovery'
        self.destination.mkdir(mode=0o700)

    def test_archive_replays_dirty_and_unpublished_git_work(self):
        path = self.checkout / 'source'
        path.write_bytes(b'unpushed\x00commit\n')
        recovery._git(self.checkout, 'commit', '-qam', 'unpublished')
        path.write_bytes(b'staged\x00value\n')
        recovery._git(self.checkout, 'add', 'source')
        path.write_bytes(b'unstaged\x00value\n')
        (self.checkout / 'new').write_bytes(b'untracked\x00value\n')
        archived = recovery.archive(self.repo, self.checkout, self.destination)
        restored = self.root / 'restored'
        subprocess.run(['git', 'clone', '-q', str(self.repo), str(restored)], check=True)
        recovery._git(restored, 'fetch', str(archived / 'source.bundle'), 'HEAD')
        recovery._git(restored, 'checkout', '-q', '--detach', 'FETCH_HEAD')
        recovery._git(restored, 'apply', '--index', str(archived / 'staged.patch'))
        recovery._git(restored, 'apply', str(archived / 'working.patch'))
        self.assertEqual((restored / 'source').read_bytes(), path.read_bytes())
        self.assertEqual(recovery._git(restored, 'show', ':source'), b'staged\x00value\n')
        self.assertEqual((archived / 'file-0').read_bytes(), b'untracked\x00value\n')
        self.assertTrue((archived / 'verified.json').is_file())

    def test_only_owned_published_checkout_can_retire(self):
        with patch.object(permits, 'owned', return_value=False):
            self.assertFalse(recovery.retire(self.repo, self.checkout)[0])
        self.assertTrue(self.checkout.exists())
        with (patch.object(permits, 'owned', return_value=True),
              patch.object(permits, 'release', return_value=True) as release,
              patch.object(recovery.disk_guard, 'mount_points', return_value=set()),
              patch.object(recovery.disk_guard, 'busy_reason', return_value=None),
              patch.object(recovery, '_published', return_value=True),
              patch.object(recovery.git_housekeeping, 'quiesce')):
            self.assertTrue(recovery.retire(self.repo, self.checkout)[0])
        self.assertFalse(self.checkout.exists())
        self.assertNotIn(str(self.checkout), permits._registered(self.repo))
        release.assert_called_once_with(self.repo, self.checkout)

    def test_interrupted_cleanup_records_its_disposition_in_the_recovery_journal(self):
        with (patch.object(permits, 'enabled', return_value=True),
              patch.object(permits, 'Capacity') as capacity,
              patch.object(recovery, 'retire', side_effect=[(False, 'busy'), (True, 'published')])):
            capacity.return_value.adopt_interrupted.return_value = (self.repo, self.checkout)
            self.assertEqual(recovery.reconcile_interrupted(self.root)['status'], 'held')
            self.assertEqual(recovery.reconcile_interrupted(self.root)['status'], 'removed')
        journal = self.root / 'runs/gem-checkout-reconciliations.jsonl'
        rows = [json.loads(line) for line in journal.read_text().splitlines()]
        self.assertEqual([(row['status'], row['reason']) for row in rows], [('held', 'busy'), ('removed', 'published')])

    def test_generic_cleanup_cannot_remove_a_legacy_gem_checkout(self):
        with (patch.object(permits, 'enabled', return_value=True),
              patch.object(permits, 'owned', return_value=False)):
            self.assertFalse(recovery.remove_worktree(None, SimpleNamespace(repo=self.repo), self.checkout))
        self.assertTrue(self.checkout.exists())
        self.assertIn(str(self.checkout), permits._registered(self.repo))

    def test_unverified_worktree_remains_charged(self):
        with (patch.object(permits, 'owned', return_value=True),
              patch.object(permits, 'release') as release,
              patch.object(recovery.disk_guard, 'mount_points', return_value=set()),
              patch.object(recovery.disk_guard, 'busy_reason', return_value=None),
              patch.object(recovery, '_published', return_value=True),
              patch.object(recovery.git_housekeeping, 'quiesce'),
              patch.object(recovery.git_housekeeping, 'remove_linked_worktree', return_value=(False, 'busy'))):
            self.assertEqual(recovery.retire(self.repo, self.checkout), (False, 'busy'))
        self.assertTrue(self.checkout.exists())
        release.assert_not_called()


if __name__ == '__main__':
    unittest.main()
