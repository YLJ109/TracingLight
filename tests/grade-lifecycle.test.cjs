const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const assert = require('node:assert/strict');
fs.mkdirSync('data/cache', { recursive: true });
const dir = fs.mkdtempSync(path.resolve("data/cache/review-"));
const dbFile = path.join(dir, "check.db");
Object.assign(process.env, { DATABASE_PATH: dbFile, TRACINGLIGHT_SQLITE_DRIVER: "sqljs", JWT_SECRET: crypto.randomBytes(32).toString("hex"), AI_EXECUTION_MODE: "direct", ZHIPU_API_KEY: "", TL_EMBEDDING_MODE: "off" });
const { initDb, closeDb, getSqlite } = require("../src/storage/database/db.ts"), { NextRequest } = require("next/server");
async function call(route, method = "GET", payload, id, userId = 3, query = "", token_version = 0) {
    const token = require("jsonwebtoken").sign({ userId, token_version }, process.env.JWT_SECRET);
    const req = new NextRequest("http://localhost/api/" + route + query, { method, headers: { Authorization: "Bearer " + token, "content-type": "application/json" }, body: payload && JSON.stringify(payload) });
    const res = await require("../src/app/api/" + route + "/route.ts")[method](req, { params: Promise.resolve({ id: String(id) }) });
    return { status: res.status, ...await res.json() };
}
(async () => {
    try {
        require("node:child_process").execFileSync(process.execPath, ["--import", "tsx", "src/storage/database/seed.ts"], { stdio: "pipe" });
        await initDb();
        const db = getSqlite();
        const run = s => db.run(s);
        const scalar = s => db.exec(s)[0].values[0][0];
        run("update assignment set grades_published=0,title='UNSHOWN' where id=8");
        run("update grading_task set overall_comment='TEST_COMMENT',completed_at='2099-01-01' where assignment_id=8 and student_id=3");
        run("insert into exam_attempt(exam_id,enroll_id,student_id,started_at,deadline,submitted_at,status) select 1,id,3,'2026-01-01','2026-01-02','2026-01-02','submitted' from exam_enroll where exam_id=1 and student_id=3");
        run("insert into exam_answer(attempt_id,exam_id,student_id,question_id) select id,1,3,(select json_extract(question_ids,'$[0]') from exam where id=1) from exam_attempt where exam_id=1");
        run("insert into exam_grading(answer_id,exam_id,student_id,question_id,knowledge_point_id,full_score,question_type,total_score,status) select a.id,1,3,q.id,q.knowledge_point_id,10,q.question_type,7,'completed' from exam_answer a join question q on a.question_id=q.id");
        const hiddenTask = scalar('select id from grading_task where assignment_id=8 and student_id=3 limit 1');
        const review = await call('teacher/assignments/grade/override', 'POST', { grading_task_id: hiddenTask, override_comment: 'HIDDEN_FEEDBACK' }, null, 2);
        assert.equal(review.status, 200);
        assert.ok(!(await call('notifications')).data.some(n => n.message.includes('HIDDEN_FEEDBACK')));
        const p = (await call("student/profile")).data;
        const aw = (await call("student/assignments/[id]", "GET", null, 8)).data;
        const ex = await call("student/exams/[id]/result", "GET", null, 1);
        assert.equal(aw.my_score, null);
        assert.equal(ex.reason, 'not_published');
        assert.ok(!p.trendData.some(r => r.week === 'UNSHOWN'));
        assert.ok(!p.growthTimeline.some(x => x.desc === 'TEST_COMMENT'));
        assert.equal(p.examPerformance.examList.length, 0);
        assert.ok(!Object.hasOwn(p.student, 'password'));
        run("update assignment set status='closed' where id=1");
        const ret = await call("teacher/assignments/return", "POST", { assignment_id: 1, student_id: 3, comment: "redo" }, 1, 1);
        const reopen = await call("teacher/assignments/[id]/reopen", "PATCH", { allow_resubmit: true }, 1, 1);
        const response = await call("student/assignments/submit", "POST", { assignment_id: 1, answers: JSON.parse(scalar('select question_ids from assignment where id=1')).map(question_id => ({ question_id, student_answer: "" })) });
        assert.deepEqual([ret.status, reopen.status, response.status], [200, 200, 200]);
        const q = scalar("select id from question where course_id=1 and question_type='single_choice' limit 1");
        run("update assignment set status='published',grades_published=0,allow_resubmit=1,question_ids=json_array(" + q + "),question_scores=json_object('" + q + "',10),total_score=10 where id=9");
        const submit = text => call("student/assignments/submit", "POST", { assignment_id: 9, answers: [{ question_id: q, student_answer: text }] });
        const key = scalar("select answer from question where id=" + q);
        const {processGradingJobs}=require('../src/modules/jobs/grading-jobs.ts');
        await processGradingJobs();
        const first = await submit(key === 'A' ? 'B' : 'A');
        await processGradingJobs();
        const original = scalar("select id from grading_task where assignment_id=9 and student_id=3");
        const second = await submit(key);
        await processGradingJobs();
        const latest = scalar("select total_score=full_score from grading_task where assignment_id=9 and student_id=3 and status='completed'");
        const release = await call('teacher/assignments/[id]/publish-grades', 'POST', {}, 9, 1);
        const mistakes = async () => (await call('student/errors')).data.filter(x => x.assignment_id === 9 && x.question_id === q);
        assert.deepEqual([first.status, second.status, latest, release.status, (await mistakes()).length], [200, 200, 1, 200, 0]);
        const obsolete = await call('teacher/assignments/grade/override', 'POST', { grading_task_id: original, override_comment: 'review' }, null, 1);
        assert.equal(obsolete.status, 409);
        // A late submission is hidden until reviewed without retracting the first student's result.
        const submitLate=await call('student/assignments/submit','POST',{assignment_id:9,answers:[{question_id:q,student_answer:key==='A'?'B':'A'}]},null,4);
        assert.equal(submitLate.status,200);
        const publishLate=()=>call('teacher/assignments/[id]/publish-grades','POST',{},9,1);
        assert.equal((await publishLate()).status,409);
        await processGradingJobs();
        const detailFor=async userId=>(await call('student/assignments/[id]','GET',null,9,userId)).data;
        assert.equal((await detailFor(3)).my_score,10);
        assert.equal((await detailFor(4)).my_score,null);
        assert.equal((await detailFor(4)).questions[0].answer,null);
        assert.equal((await publishLate()).status,200);
        assert.equal((await detailFor(4)).my_score,0);
        const points = async () => (await call('student/points')).data;
        const before = await points();
        const live = (body, user = 1) => call('classroom', 'POST', body, null, user);
        const { id } = await live({ action: 'create', kind: 'buzz', courseId: 1, title: 'fixture', minutes: 5 });
        await live({ action: 'respond', id, value: 'buzz' }, 3);
        const award = await live({ action: 'award', id, studentId: 3, amount: 5 });
        const revoke = await live({ action: 'revoke', id, studentId: 3 });
        const after = await points();
        assert.deepEqual([award.status, revoke.status], [200, 200]);
        for (const field of ['balance', 'total_earned', 'total_spent'])
            assert.equal(after[field], before[field]);
        const beforeProfile = (await call('student/profile')).data;
        const admin = scalar("select id from user where role='admin' limit 1");
        const move = await call("admin/users", "POST", { action: "assign_class", class_id: 2, previous: 1, user_id: 3 }, null, admin);
        const old = await call('student/profile');
        const fresh = (await call('student/profile', 'GET', null, null, 3, '', 1)).data;
        const uncached = (await call('student/profile', 'GET', null, null, 3, '?nocache=1', 1)).data;
        assert.deepEqual([move.status, old.status, beforeProfile.courses.length, fresh.courses.length, uncached.courses.length], [200, 401, 4, 0, 0]);
    }
    finally {
        closeDb();
        if (path.dirname(dir) === path.resolve("data/cache") && path.basename(dir).startsWith("review-")) {
            fs.rmSync(dbFile, { force: true });
            fs.rmdirSync(dir);
        }
    }
})().catch(err => { console.error(err.name, err.message?.slice(0, 130), err.stack?.split("\n").find(l => l.includes("grade-lifecycle"))); process.exitCode = 1; });
