import { ReviewWorkspace } from '@/features/grading/review-workspace';

export default async function GradePage({params}:{params:Promise<{id:string}>}) {
  const {id}=await params;
  return <ReviewWorkspace key={id} id={id}/>;
}
