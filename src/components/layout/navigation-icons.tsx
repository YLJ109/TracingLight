import { FeatureIcon, type FeatureIconName } from '@/components/ui/feature-icon';

function glyph(name:FeatureIconName) {
  return function NavigationIcon({className}:{className?:string}) {
    return <FeatureIcon name={name} className={className}/>;
  };
}

export const TodayIcon=glyph('home');
export const CourseIcon=glyph('course');
export const ClassIcon=glyph('classroom');
export const WorkIcon=glyph('work');
export const ExamIcon=glyph('exam');
export const ErrorIcon=glyph('errors');
export const MapIcon=glyph('graph');
export const CompassIcon=glyph('compass');
export const TrendsIcon=glyph('trends');
export const PeopleIcon=glyph('people');
export const DiscussionIcon=glyph('discussion');
export const FolderIcon=glyph('folder');
export const BankIcon=glyph('bank');
export const RulesIcon=glyph('rules');
export const OverviewIcon=glyph('overview');
export const MonitorIcon=glyph('monitor');
export const QueueIcon=glyph('queue');
export const OrgIcon=glyph('org');
export const LogIcon=glyph('log');
export const ArchiveIcon=glyph('archive');
export const PersonIcon=glyph('people');
export const AssistantIcon=glyph('ai');
