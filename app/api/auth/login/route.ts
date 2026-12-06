import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { createSession,sessionCookie } from "@/lib/auth";
export const runtime="nodejs";

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 5;
const failures = new Map<string, { count: number; resetAt: number }>();

function clientKey(request: Request) {
 const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
 return forwarded || request.headers.get("x-real-ip") || "unknown";
}

function retryAfter(key: string) {
 const record = failures.get(key);
 if (!record || record.resetAt <= Date.now()) {
  failures.delete(key);
  return 0;
 }
 return Math.ceil((record.resetAt - Date.now()) / 1000);
}

function recordFailure(key: string) {
 const now = Date.now();
 const current = failures.get(key);
 const record = !current || current.resetAt <= now
  ? { count: 1, resetAt: now + WINDOW_MS }
  : { count: current.count + 1, resetAt: current.resetAt };
 failures.set(key, record);
 return record;
}

export async function POST(request:Request){
 const key = clientKey(request);
 const blockedFor = retryAfter(key);
 if (blockedFor > 0) return NextResponse.json({error:"محاولات تسجيل الدخول كثيرة. حاول لاحقاً."},{status:429,headers:{"Retry-After":String(blockedFor)}});
 const expected=process.env.NEXORA_ADMIN_PASSWORD;
 if(!expected||!process.env.NEXORA_SESSION_SECRET) return NextResponse.json({error:"يلزم إعداد NEXORA_ADMIN_PASSWORD وNEXORA_SESSION_SECRET في إعدادات الاستضافة."},{status:503});
 const body=await request.json().catch(()=>({})) as {password?:unknown};
 if(typeof body.password!=="string")return NextResponse.json({error:"أدخل كلمة المرور."},{status:400});
 const a=Buffer.from(body.password),b=Buffer.from(expected);
 if(a.length!==b.length||!timingSafeEqual(a,b)){
  const record = recordFailure(key);
  if(record.count >= MAX_FAILURES) return NextResponse.json({error:"محاولات تسجيل الدخول كثيرة. حاول بعد 15 دقيقة."},{status:429,headers:{"Retry-After":String(Math.ceil((record.resetAt-Date.now())/1000))}});
  return NextResponse.json({error:"كلمة المرور غير صحيحة."},{status:401});
 }
 failures.delete(key);
 const token=await createSession();const response=NextResponse.json({ok:true});response.headers.set("Set-Cookie",sessionCookie(token));return response;
}
