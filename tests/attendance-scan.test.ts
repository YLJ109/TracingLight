import test from 'node:test';
import assert from 'node:assert/strict';
import { attendanceCode, scannedAttendanceCode } from '../src/lib/classroom';

const origin = 'https://campus.example';
const path = '/student/attendance';
const hash = '#sign=55-001239';

test('attendance QR and direct links preserve six digits and bind to the selected session', () => {
  assert.deepEqual(attendanceCode(hash), {sessionId:55, code:'001239'});
  assert.equal(scannedAttendanceCode(origin + path + hash, origin, 55), '001239');
  assert.equal(scannedAttendanceCode(origin + path + hash, origin, 56), null);
});

test('reject external QR payloads, non-canonical links and invalid session identifiers', () => {
  for (const prefix of ['https://other.example', origin + '.invalid', origin + '@other.example', 'javascript:', '']) {
    assert.equal(scannedAttendanceCode(prefix + path + hash, origin, 55), null);
  }
  for (const suffix of ['?a=1' + hash, '/other' + hash, hash + '&next=1', hash + '1',
    '#sign=0-123456', '#sign=055-123456', '#sign=55-12345', '#sign=9007199254740992-123456']) {
    assert.equal(attendanceCode(suffix), null);
    assert.equal(scannedAttendanceCode(origin + path + suffix, origin, 55), null);
  }
});
