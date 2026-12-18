import { BackButton } from '@/components/ui/back-button';

export function AssignmentHeading({title,description,assignment}:{title:string;description:string;assignment?:string}) {
  return <div className="flex items-center gap-3">
    <BackButton/>
    <div>
      <h1 className="page-title">{title}{assignment && <span className="ml-3 text-base font-medium text-muted-foreground">{assignment}</span>}</h1>
      <p className="mt-1 text-sm text-muted-foreground">{description}</p>
    </div>
  </div>;
}
