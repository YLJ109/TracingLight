import { NextResponse } from 'next/server';

export function POST() {
  const response = NextResponse.json({ success: true });
  response.cookies.set('tracinglight_token', '', {
    path: '/', httpOnly: true, sameSite: 'lax', maxAge: 0,
  });
  return response;
}
