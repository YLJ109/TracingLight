import type { TeachingTask } from '@/services/teaching-inbox';
import type { assignmentTrend } from '@/services/assignment-trend';

interface Topic {kpId:number;kpName:string;avgMastery:number}
export interface Analytics {
  inbox:TeachingTask[];
  students:{id:number;name:string;level:string|null;avgScore:number;completedAssignments:number;
    radarData:Record<string,number>}[];
  overview:{avgMasteryRate:number|null;avgScore:number|null;participationRate:number;totalStudents:number;errorResolutionRate:number};
  weakKnowledgePoints:Topic[];
  strongKnowledgePoints:Topic[];
  errorTypeDistribution:{type:string;count:number}[];
  levelDistribution:Record<string,number>;
  classBreakdown:{classId:number;className:string;grade?:string;totalStudents:number;avgScore:number|null;
    participationRate:number;totalErrors:number;errorResolutionRate:number}[];
  readingStats:{anytimeCount:number;totalReadonlySeconds:number;completedMaterials:number;totalMaterials:number};
  courses:{id:number;name:string}[];
  classes:{id:number;name:string}[];
  heatmapData:{studentId:number;kpName:string;kpId:number;mastery:number}[];
  trendData:ReturnType<typeof assignmentTrend>;
}
export interface CommonIssuesData {
  summary:string; aiGenerated:boolean;
  issues:{knowledgePointName:string;courseName:string;affectedStudents:number;avgMastery:number;
    errorCount:number;topErrorType:string;actionSuggestion?:string}[];
  atRisk:{studentId:number;name:string;avgScore:number;reasons:string[];errorCount:number;
    errorResolutionRate:number;aiDiagnosis?:string}[];
}
