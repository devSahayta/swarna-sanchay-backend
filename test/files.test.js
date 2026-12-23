import './env.js';
import assert from 'node:assert/strict';
import test from 'node:test';

const { sniff } = await import('../src/lib/files.js');

test('file type comes from the bytes', () => {
  assert.equal(sniff(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), 'image/jpeg');
  assert.equal(sniff(Buffer.from('%PDF-1.7')), 'application/pdf');
  assert.equal(sniff(Buffer.from('RIFF1234WEBP')), 'image/webp');
  assert.equal(sniff(Buffer.from('<svg onload=alert(1)>')), null);
  assert.equal(sniff(Buffer.alloc(0)), null);
});
