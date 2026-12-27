# JOV-3675 · People, profiles, links and analytics

This inventory maps the controls on main (62e48619fe) to their intended places in the shared rail. It is a migration checklist. A row here does not certify implementation.

## All panels

| Existing behavior | Destination |
| --- | --- |
| Select or focus an item, change selection, dismiss with Close or Escape | Shared shell and existing selection owner. Restore focus to the opener and reset item-specific state. |
| Header menu, table actions and context menu | One kind-specific builder with the same ordering, eligibility, disabled state and callbacks. |
| Loading, refresh, read error, retry, pending write, write failure, locked or unshared data | Shared states. Keep existing data during background refresh. |
| Missing selection, empty strings, unknown measurements and unavailable actions | Close or omit. Keep measured zeroes. Hide empty tabs and a lone tab bar. |
| Public address controlled by Jovie | First Details property toggles Visibility using the public route's own rule and preserves the address. Third-party URLs and lifecycle labels alone do not establish visibility. |

## Team contact

Both ContactsTable and SettingsContactsSection use the same definition.

| Existing behavior | Destination |
| --- | --- |
| Initials, display name with company fallback, role or custom label | Picture, title and subtitle |
| Info fields | Details editors for name, company, role, email and phone. Preserve entry for a new contact. |
| Copy email or phone, open email, call phone | Field actions with the original mailto and tel targets |
| Preferred contact method | Details selector for email or phone when both exist |
| Coverage summary and Territories tab | Details territory rows. Worldwide replaces regions, selecting a region clears Worldwide, and toggling the last choice clears it. |
| Copy email, copy phone, delete contact | buildContactActions and existing deletion confirmation |
| Debounced edits, close while saving, failed save | Coalesce changes, flush pending save before closing, retain error and retry path. |
| Activity | No event stream in EditableContact. Omit the tab. |

## Connected profile, web page or connector

| Existing behavior | Destination |
| --- | --- |
| Brand or source photo, fallback artwork, name, platform and handle | Picture, title and quiet lines |
| Shareable URL and copy | Link slot. Prefer tracked URL for social sharing. Keep source inspection on the original URL. |
| Search rank and movement since previous observation | Measured metric and trend only when unlocked |
| Type, monitoring, status, next action and signals | Key facts if rank is absent, remaining properties and signals in Details. Preserve paused, active, unavailable, restricted and attention states. |
| Source inspection | Details with page title, observed name and photo. Keep unsupported, unavailable, checking, metadata-only and portrait states distinct. Retry Source when supported. |
| Identity evidence and answer | Details with source count, labels and confidence when known. Yes, No and Unsure keep their pending lock and save failure recovery. |
| View Details, Open, Ask Jovie, Edit Profile, Fix With Jovie, Fix Photo, Remove From Jovie Profile | buildConnectionActions with eligibility checks, removal confirmation and recovery intact |
| Fix observed display name or profile photo | Keep the specific field in the fix callback. |
| Open, Inspect Source, Connect, Reconnect, Upgrade or Review | One derived footer step. Retain the original external, connector, billing and profile settings destinations. |
| Inline settings for the editable artist | Keep the existing SettingsProfileSection editor and refresh callback where offered. Build 1 owns the separate self-profile panel. |

## Add connection

One flow section. Keep the home choices Add Profile and Review Suggestions, saved suggestions count and pending state. Preserve Back, Close and candidate preview reset. The existing review queue retains retry, accept and reject.

The URL or handle input keeps blank, invalid, detected and suggested states. Preserve canonicalization, existing-platform filtering, detected identity, pointer selection, wrapping arrow navigation and Enter. Review Profile advances only with a valid candidate.

## Photo sync

One flow section compares Current with Proposed or Recorded, including destination, exception or status and network-write support. Keep missing, stale, mismatch and matched cases. Add Photo validates image type and releases temporary URLs. Refresh rechecks stale observations and disables duplicate requests.

Use one footer action per phase. Apply requires an eligible proposal, saving locks the action, Retry repeats the failed operation, and Undo restores the preview. Restore saved records by artist and surface on reopen. Recording is local and never claims a network write.

## Music service match

| Existing behavior | Destination |
| --- | --- |
| Artist, service icon and name, missing artist image | Service logo, artist title with service fallback, service subtitle and missing-image property |
| Verified tracks, source, status and confirmation date | Measured count above Details. Human labels for manual, discovery, ISRC and imported sources. Preserve confirmed, automatically confirmed and suggested states. |
| View on service | External link slot when a URL exists |
| Confirm Match and Reject | Confirm footer and Reject in the shared action builder for suggestions with a selected profile. Lock both during either request. |
| Remove platform | Builder action on eligible linked matches. Retain confirmation, cancel, busy dismissal guard, disconnect reason, success and failure recovery. |
| Add Platform and discovery | Stay in DspPresenceView with selection and refresh behavior. |

## Link

| Existing behavior | Destination |
| --- | --- |
| Page title, type, lifecycle status, campaign and UTM summary | Header and Details. Preserve active, draft, scheduled and archived distinctions. |
| Performance | Measured clicks, scans or time-window count with its original unit |
| Open Jovie link and copy clean link | Permanent link slot and existing stewardship builder |
| Destination | Destinations tab, one 48 px logo row per real destination with Open and Copy Link in the hover and keyboard menu |
| Copy Tracked Link, Copy Link, Copy With UTM | Stewardship actions and Where To Share when useful presets exist. Preserve recursive preset search, short-link attribution, disabled eligibility, timed copied state, clipboard failure and retry. |
| Open Entity | Existing builder and footer when the entity route resolves |
| Focused row changes, dismissal and unmount | Keep row selection and focus restoration. Clear copied feedback when switching items. |

## Analytics

| Existing behavior | Destination |
| --- | --- |
| Audience funnel, live 7 or 30 days, static 30 days | Analytics title and range. Keep live selection and fixed preview. |
| Profile views, unique users and subscribers | Up to three measured metrics. Preserve capture ratio when supported by the funnel model. |
| Link clicks, listen clicks and tip link visits | Measured engagement rows under Links, including real zeroes |
| Top five cities, countries, referrers and links | Cities, Countries, Sources and Links rows with formatted counts or clicks. Preserve Direct for absent referrer. |
| View Countries when city data is unavailable | Countries becomes the first available tab when cities are absent. |
| Failed query and Retry, initial load, background fetch, measured empty audience and Share Your Profile | Shared load and failure states, retry the same range, keep stale results during refresh, offer the existing share route for an empty audience. |
