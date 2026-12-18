import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/storage/database/db';
import { user, course, school, college, major, classInfo, question, assignment, exam } from '@/storage/database/shared/schema';
import { requireAuth } from '@/lib/server-auth';
import { usageStatement, usageSummary } from '@/services/model-usage';
import { csvText } from '@/lib/csv';
import { listSemesters } from '@/services/semesters';
import { directory, courseChange, changeCourse, CourseConflict } from '@/services/course-directory';
import { changeOrganization, organizationChange, OrganizationConflict } from '@/services/organization';
import { eq, count } from 'drizzle-orm';

export async function GET(request: NextRequest) {
  try {
    const authUser = await requireAuth(request, 'admin');
    if (!authUser) return NextResponse.json({ error: '未登录或无权访问' }, { status: 401 });
    const db = getDb();

    const view = request.nextUrl.searchParams.get('view');
    if (view==='usage-statement') {
      const rows=usageStatement();
      return new NextResponse(csvText([
        ['日期（北京时间）','模型','调用次数','返回完整用量次数','输入 Token','缓存命中','缓存未命中','缓存状态未知的输入','输出 Token','已计价次数','未计价次数','已计价部分预估费用（元）'],
        ...rows.map(row=>[row.day,row.model,row.calls,row.metered,row.input,row.cacheHit,row.cacheMiss,
          row.unknownInput,row.output,row.priced,row.calls-row.priced,row.cost?.toFixed(10)]),
      ]),{headers:{
        'Content-Type':'text/csv; charset=utf-8','Cache-Control':'private, no-store',
        'Content-Disposition':'attachment; filename="model-usage-30-days.csv"',
      }});
    }
    if (view === 'usage') return NextResponse.json(usageSummary(),{headers:{'Cache-Control':'private, no-store'}});
    if (view === 'organization') {
      const organization = {
        schools: db.select().from(school).all(), colleges: db.select().from(college).all(),
        majors: db.select().from(major).all(), classes: db.select().from(classInfo).all(),
      };
      return NextResponse.json({success:true,data:{organization}});
    }
    if (view === 'courses') {
      const courses=directory();
      const teachers=db.select({id:user.id,name:user.real_name}).from(user).where(eq(user.role,'teacher')).all();
      const classes=db.select({id:classInfo.id,name:classInfo.name}).from(classInfo).all();
      return NextResponse.json({success:true,data:{courses},teachers,classes,semesters:listSemesters()},
        {headers:{'Cache-Control':'private, no-store'}});
    }
    const roles=db.select({role:user.role,n:count()}).from(user).groupBy(user.role).all();
    const types=db.select({type:question.question_type,n:count()}).from(question)
      .where(eq(question.is_active,true)).groupBy(question.question_type).all();
    const stats={
      totalUsers:roles.reduce((sum,row)=>sum+row.n,0),
      totalQuestions:types.reduce((sum,row)=>sum+row.n,0),
      totalCourses:db.select({n:count()}).from(course).get()!.n,
      totalClasses:db.select({n:count()}).from(classInfo).get()!.n,
      totalAssignments:db.select({n:count()}).from(assignment).get()!.n,
      totalExams:db.select({n:count()}).from(exam).get()!.n,
      roleCount:Object.fromEntries(roles.map(r=>[r.role,r.n])),
      typeCount:Object.fromEntries(types.map(t=>[t.type,t.n])),
    };
    return NextResponse.json({success:true,data:{stats}});
  } catch (e) {
    console.error('Admin overview error:', e);
    return NextResponse.json({ error: '获取数据失败' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const admin=await requireAuth(request,'admin');
  if (!admin) return NextResponse.json({error:'仅限管理员'},{status:403});
  if (request.nextUrl.searchParams.get('view')==='courses') {
    const input=courseChange.safeParse(await request.json().catch(()=>null));
    if (!input.success) return NextResponse.json({error:'请核对课程、教师和班级'},{status:400});
    try { return NextResponse.json({id:changeCourse(admin.userId,input.data)}); }
    catch(error) { return NextResponse.json({error:error instanceof CourseConflict?error.message:'课程保存失败'},{status:409}); }
  }
  const parsed=organizationChange.safeParse(await request.json().catch(()=>null));
  if (!parsed.success) return NextResponse.json({error:'请检查组织名称及上级组织'},{status:400});
  try {
    return NextResponse.json({success:true,id:changeOrganization(admin.userId,parsed.data)});
  } catch (error) {
    if (error instanceof OrganizationConflict) return NextResponse.json({error:error.message},{status:409});
    if (/foreign key/i.test(String(error)+' '+String(error instanceof Error && error.cause)))
      return NextResponse.json({error:'组织仍有关联数据或上级已失效，请刷新后核对'},{status:409});
    return NextResponse.json({error:'保存失败，请刷新后核对'},{status:500});
  }
}
