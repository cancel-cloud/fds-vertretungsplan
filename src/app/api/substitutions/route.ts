import type { NextRequest } from 'next/server';
import { getSubstitutionResponse } from '@/lib/server/substitution-response';

export function GET(request: NextRequest) {
  return getSubstitutionResponse(request);
}
