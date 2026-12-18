import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const gradingJobs = sqliteTable('grading_job', {
  id: text('id').primaryKey(),
  teacherId: integer('teacher_id').notNull(),
  assignmentId: integer('assignment_id').notNull(),
  studentId: integer('student_id').notNull(),
  version: text('version').notNull(),
  status: text('status').notNull(),
  result: text('result', { mode: 'json' }).$type<Record<string, unknown>>(),
  error: text('error'),
  lease: integer('lease').notNull().default(0),
  attempt: integer('attempt').notNull().default(0),
  createdAt: integer('created_at').notNull(),
});
