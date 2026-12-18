import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb, saveDb } from '@/storage/database/db';
import { requireAuthWithStatus } from '@/lib/server-auth';
import { and, eq, sql, inArray } from 'drizzle-orm';
import { user, auditLog, classInfo, course, courseAssistant, courseMember, courseRosterPolicy } from '@/storage/database/shared/schema';
import { hashPassword } from '@/lib/password';

// 允许的角色白名单
const ALLOWED_ROLES = ['admin', 'teacher', 'student', 'assistant'] as const;

type UserTransaction = Parameters<Parameters<ReturnType<typeof getDb>['transaction']>[0]>[0];

function clearSelections(tx:UserTransaction, studentId:number) {
  const membership=eq(courseMember.student_id,studentId);
  tx.update(courseRosterPolicy).set({version:sql`${courseRosterPolicy.version}+1`})
    .where(inArray(courseRosterPolicy.course_id,tx.select({id:courseMember.course_id}).from(courseMember).where(membership))).run();
  tx.delete(courseMember).where(membership).run();
}

// 使该用户的旧 token 全部失效（物理表经迁移已含 token_version 列）
async function bumpTokenVersion(userId: number): Promise<void> {
  await getDb().update(user)
    .set({ token_version: sql`COALESCE(${user.token_version}, 0) + 1` })
    .where(eq(user.id, userId))
    .execute();
}

// GET - 获取用户列表（管理端）
export async function GET(request: NextRequest) {
  try {
    const { user: authUser, status } = await requireAuthWithStatus(request, 'admin');
    if (!authUser) return NextResponse.json({ error: status === 403 ? '权限不足' : '未登录' }, { status });
    const db = getDb();
    const users = await db.select({
      id: user.id,
      username: user.username,
      real_name: user.real_name,
      role: user.role,
      class_id: user.class_id,
      student_level: user.student_level,
      is_active: user.is_active,
      created_at: user.created_at,
    }).from(user).execute();

    const links = db.select().from(courseAssistant).all();
    const courses = db.select({id:course.id,name:course.name,semester:course.semester}).from(course).all();
    return NextResponse.json({ success: true, data: users.map(row => row.role==='assistant'
      ? {...row, courses:links.filter(c=>c.assistant_id===row.id).map(c=>c.course_id)} : row), courses },
      {headers:{'Cache-Control':'private, no-store'}});
  } catch (e) {
    if (e && typeof (e as { status?: number }).status === 'number') return e as NextResponse;
    console.error('Admin list users error:', e);
    return NextResponse.json({ error: '获取用户列表失败' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user: authUser, status } = await requireAuthWithStatus(request, 'admin');
    if (!authUser) return NextResponse.json({ error: status === 403 ? '权限不足' : '未登录' }, { status });
    const db = getDb();

    const body = await request.json().catch(()=>null);
    if (!body || typeof body!=='object') return NextResponse.json({error:'无效操作'},{status:400});
    const action = body.action;

    const writeAudit = async (action: string, targetId: string, detail: string) => {
      await db.insert(auditLog).values({
        operator_id: authUser.userId,
        operator_name: authUser.username,
        action,
        target_type: 'user',
        target_id: String(targetId),
        detail,
      }).execute();
    };

    if (action === 'assistant_courses') {
      const ids=z.array(z.number().int().positive().safe()).max(500);
      const parsed=z.object({user_id:z.number().int().positive().safe(),courses:ids,previous:ids}).safeParse(body);
      if (!parsed.success) return NextResponse.json({error:'课程授权参数无效'},{status:400});
      const {user_id:target,previous,courses}=parsed.data;
      const assistant=db.select({role:user.role}).from(user).where(eq(user.id,target)).get();
      if (assistant?.role!=='assistant') return NextResponse.json({error:'请刷新账号角色'},{status:409});
      const owned=eq(courseAssistant.assistant_id,target);
      const current=db.select({id:courseAssistant.course_id}).from(courseAssistant).where(owned).all().map(c=>c.id);
      const active=new Set(db.select({id:course.id}).from(course).all().map(c=>c.id));
      if (courses.length!==new Set(courses).size || courses.some(id=>!active.has(id)))
        return NextResponse.json({error:'课程不存在或重复'},{status:400});
      if (previous.sort().join()!==current.sort().join())
        return NextResponse.json({error:'课程权限已更新，请刷新后重试'},{status:409});
      db.transaction(tx=>{
        tx.delete(courseAssistant).where(owned).run();
        for (const id of courses) tx.insert(courseAssistant).values({course_id:id,assistant_id:target}).run();
        tx.insert(auditLog).values({operator_id:authUser.userId,operator_name:authUser.username,
          action,target_type:'user',target_id:String(target),detail:JSON.stringify({previous,courses})}).run();
      });
      saveDb();
      return NextResponse.json({success:true});
    }

    if (action === 'assign_class' || action === 'import') {
      const classId=z.number().int().positive().safe().nullable().safeParse(body.class_id);
      const bad=(error:string)=>NextResponse.json({error},{status:400});
      if (!classId.success || (classId.data!==null && !db.select().from(classInfo).where(eq(classInfo.id,classId.data)).get()))
        return bad('请选择有效班级');
      if (action==='assign_class') {
        const student=db.select().from(user).where(eq(user.id,Number(body.user_id))).get();
        if (student?.role!=='student') return bad('只能对学生分班');
        if (student.class_id!==body.previous) return bad('班级已变更，请刷新后重试');
        db.transaction(tx=>{
          if(student.class_id!==classId.data) clearSelections(tx,student.id);
          tx.update(user).set({class_id:classId.data,token_version:(student.token_version??0)+1})
            .where(eq(user.id,student.id)).run();
          tx.insert(auditLog).values({operator_id:authUser.userId,operator_name:authUser.username,
            action,target_type:'user',target_id:String(student.id),detail:String(student.class_id)+' → '+classId.data}).run();
        });
      } else {
        const role = body.role === undefined ? 'student' : body.role;
        if (!ALLOWED_ROLES.includes(role) || (role!=='student' && classId.data!==null)) return bad('导入角色与班级不匹配');
        if (role==='admin' && body.confirm_admin!==true) return bad('请确认授予管理员权限');
        const parsed=z.array(z.object({
          username:z.string().trim().min(1).max(64),real_name:z.string().trim().min(1).max(80),
          password:z.string().trim().min(8).refine(p=>Buffer.byteLength(p)<=72),
        })).min(1).max(50).safeParse(body.rows);
        if (!parsed.success) {
          const index=parsed.error.issues[0].path[0];
          return bad(typeof index==='number'?'第 '+(index+1)+' 行账号、姓名或密码不合规':'每次导入 1 至 50 行');
        }
        const seen=new Set<string>();
        for (const [index,row] of parsed.data.entries()) {
          if (seen.has(row.username)||db.select({id:user.id}).from(user).where(eq(user.username,row.username)).get())
            return bad('第 '+(index+1)+' 行账号重复，本批未写入');
          seen.add(row.username);
        }
        const records=parsed.data.map(row=>({...row,password:hashPassword(row.password),class_id:classId.data,role,is_active:true}));
        db.transaction(tx=>{
          for (const record of records) tx.insert(user).values(record).run();
          tx.insert(auditLog).values({operator_id:authUser.userId,operator_name:authUser.username,
            action,target_type:role==='student'?'class':'user',target_id:classId.data===null?role:String(classId.data),detail:'批量导入 '+role+' '+records.length+' 人'}).run();
        });
      }
      saveDb();
      return NextResponse.json({success:true});
    }

    if (action === 'create') {
      const { username, real_name, role, password } = body;
      if (!username || !real_name || !role) return NextResponse.json({ error: '参数不完整' }, { status: 400 });
      if (!ALLOWED_ROLES.includes(role)) return NextResponse.json({ error: '非法角色' }, { status: 400 });
      if (typeof password !== 'string' || password.trim().length < 6) {
        return NextResponse.json({ error: '密码长度不能少于 6 位' }, { status: 400 });
      }
      const exists = await db.select().from(user).where(eq(user.username, username)).execute();
      if (exists.length > 0) return NextResponse.json({ error: '用户名已存在' }, { status: 400 });
      const pwd = password;
      const inserted = (await db.insert(user).values({
        username,
        real_name,
        role,
        password: hashPassword(pwd),
        is_active: true,
      }).returning().execute())[0];
      await writeAudit('create_user', String(inserted.id), `新增账号 ${username}（${role}）`);
      saveDb();
      return NextResponse.json({ success: true, id: inserted.id });
    }

    const userId = Number(body.user_id);
    if (!Number.isSafeInteger(userId) || userId < 1) return NextResponse.json({ error: '缺少 user_id' }, { status: 400 });

    // 取出目标用户，用于最后 admin 保护及 token_version 递增
    const targetRow = db.select().from(user).where(eq(user.id, userId)).get();
    if (!targetRow) return NextResponse.json({ error: '用户不存在' }, { status: 404 });
    const lastAdmin = targetRow.role==='admin' && targetRow.is_active &&
      db.select({id:user.id}).from(user).where(and(eq(user.role,'admin'),eq(user.is_active,true))).limit(2).all().length===1;

    if (action === 'disable' || action === 'enable') {
      // 禁止禁用最后一个 admin
      if (action === 'disable' && lastAdmin) {
        return NextResponse.json({ error: '不能禁用最后一个管理员' }, { status: 400 });
      }
      db.update(user).set({
        is_active: action === 'enable',
        ...(action === 'disable' ? {token_version:(targetRow.token_version??0)+1} : {}),
      }).where(eq(user.id, userId)).run();
      await writeAudit(action === 'disable' ? 'disable_user' : 'enable_user', String(userId), `${action === 'disable' ? '禁用' : '启用'}用户 ${userId}`);
    } else if (action === 'reset_password') {
      const pwd = body.password;
      if (typeof pwd !== 'string' || pwd.trim().length < 6) {
        return NextResponse.json({ error: '密码长度不能少于 6 位' }, { status: 400 });
      }
      await db.update(user).set({ password: hashPassword(pwd) }).where(eq(user.id, userId)).execute();
      // 改密使旧 token 全部失效
      await bumpTokenVersion(userId);
      await writeAudit('reset_password', String(userId), `重置用户 ${userId} 密码`);
    } else if (action === 'change_role') {
      const role = body.role;
      if (!role) return NextResponse.json({ error: '缺少 role' }, { status: 400 });
      if (!ALLOWED_ROLES.includes(role)) return NextResponse.json({ error: '非法角色' }, { status: 400 });
      // 禁止把最后一个 admin 降级
      if (lastAdmin && role !== 'admin') {
        return NextResponse.json({ error: '不能降级最后一个管理员' }, { status: 400 });
      }
      if (role!==targetRow.role) {
        db.transaction(tx=>{
          tx.delete(courseAssistant).where(eq(courseAssistant.assistant_id,userId)).run();
          clearSelections(tx,userId);
          tx.update(user).set({role,class_id:null,student_level:null,token_version:(targetRow.token_version??0)+1})
            .where(eq(user.id,userId)).run();
          tx.insert(auditLog).values({operator_id:authUser.userId,operator_name:authUser.username,
            action,target_type:'user',target_id:String(userId),detail:targetRow.role+' → '+role}).run();
        });
      }

    } else {
      return NextResponse.json({ error: '未知操作' }, { status: 400 });
    }

    saveDb();
    return NextResponse.json({ success: true });
  } catch (e) {
    if (e && typeof (e as { status?: number }).status === 'number') return e as NextResponse;
    console.error('Admin user action error:', e);
    return NextResponse.json({ error: '操作失败' }, { status: 500 });
  }
}