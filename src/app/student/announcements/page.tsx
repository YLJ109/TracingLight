import { redirect } from 'next/navigation';
import { learningDestination } from '@/features/learning/legacy-links';

export default async function LegacyRedirect({searchParams}:{
  searchParams:Promise<Record<string,string|string[]|undefined>>;
}) {
  redirect(learningDestination(await searchParams,true));
}
