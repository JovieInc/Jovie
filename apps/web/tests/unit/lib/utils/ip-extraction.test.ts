import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { extractClientIP, isValidIP } from '@/lib/utils/ip-extraction';

describe('ip-extraction', () => {
  describe('isValidIP', () => {
    it('validates IPv4 addresses via octet ranges', () => {
      expect(isValidIP('127.0.0.1')).toBe(true);
      expect(isValidIP('255.255.255.255')).toBe(true);
      expect(isValidIP('0.0.0.0')).toBe(true);
      expect(isValidIP('256.0.0.1')).toBe(false);
      expect(isValidIP('192.168.1')).toBe(false);
      expect(isValidIP('192.168.1.1.1')).toBe(false);
      expect(isValidIP('192.168..1')).toBe(false);
      expect(isValidIP('192.168.one.1')).toBe(false);
    });

    it('validates common IPv6 formats', () => {
      expect(isValidIP('2001:0db8:85a3:0000:0000:8a2e:0370:7334')).toBe(true);
      expect(isValidIP('2001:db8::1')).toBe(true);
      expect(isValidIP('2001:db8:::1')).toBe(false);
      expect(isValidIP('2001:db8::zzzz')).toBe(false);
    });
  });

  describe('extractClientIP', () => {
    it('prefers the platform-set header', () => {
      const headers = new Headers();
      headers.set('x-vercel-forwarded-for', '192.0.2.1');
      headers.set('x-forwarded-for', '203.0.113.10, 70.41.3.18');
      headers.set('x-real-ip', '198.51.100.9');

      expect(extractClientIP(headers)).toBe('192.0.2.1');
    });

    it('falls back to forwarded-for when higher priority headers are invalid', () => {
      const headers = new Headers();
      headers.set('x-vercel-forwarded-for', '999.0.0.1');
      headers.set('x-real-ip', 'not-an-ip');
      headers.set('x-forwarded-for', '203.0.113.10, 70.41.3.18');

      expect(extractClientIP(headers)).toBe('203.0.113.10');
    });

    it.each(['cf-connecting-ip', 'true-client-ip', 'x-client-ip'])(
      'ignores %s, which the caller controls on this deployment',
      name => {
        const headers = new Headers({
          [name]: '192.0.2.1',
          'x-real-ip': '198.51.100.9',
        });
        expect(extractClientIP(headers)).toBe('198.51.100.9');
        expect(extractClientIP(new Headers({ [name]: '192.0.2.1' }))).toBe(
          'unknown'
        );
      }
    );
  });

  it('is the only place server code decides which IP header to trust', () => {
    const root = join(__dirname, '../../../..');
    const readers = ['lib', 'app']
      .flatMap(dir =>
        readdirSync(join(root, dir), { recursive: true, withFileTypes: true })
      )
      .filter(
        entry =>
          entry.isFile() &&
          /\.tsx?$/.test(entry.name) &&
          !/\.test\.tsx?$/.test(entry.name)
      )
      .map(entry => join(entry.parentPath, entry.name))
      .filter(file =>
        /['"](cf-connecting-ip|true-client-ip)['"]/.test(
          readFileSync(file, 'utf8')
        )
      )
      .map(file => relative(root, file));

    // getClientIP() reads the platform header first, then falls back for
    // hosts other than Vercel.
    expect(readers).toEqual(['lib/rate-limit/utils.ts']);
  });
});
