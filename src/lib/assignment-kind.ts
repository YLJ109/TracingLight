type AssignmentQuestion = { question_type: string; source: string | null; options: unknown };

export function isArchivedCoursework(question: AssignmentQuestion) {
  return question.question_type === 'attachment' && question.source === 'historical-import' && question.options == null;
}

export function isLabReportQuestion(question: AssignmentQuestion) {
  return question.question_type === 'attachment' && !isArchivedCoursework(question);
}
