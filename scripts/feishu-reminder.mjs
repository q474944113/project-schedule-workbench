const required = ["FEISHU_APP_ID", "FEISHU_APP_SECRET", "FEISHU_OPEN_ID", "SUPABASE_URL", "SUPABASE_KEY"];
for (const name of required) {
  if (!process.env[name]) throw new Error(`Missing environment variable: ${name}`);
}

const jsonHeaders = { "Content-Type": "application/json" };
const supabaseHeaders = {
  apikey: process.env.SUPABASE_KEY,
  Authorization: `Bearer ${process.env.SUPABASE_KEY}`,
};

function shanghaiDate() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function dateDiff(from, to) {
  return Math.round((new Date(`${to}T00:00:00Z`) - new Date(`${from}T00:00:00Z`)) / 86400000);
}

function taskMaterials(task, materials) {
  const ids = Array.isArray(task.materialIds) ? task.materialIds : task.materialId ? [task.materialId] : [];
  if (!ids.length) return "项目通用节点";
  const names = materials.filter((item) => ids.includes(item.id)).map((item) => item.name);
  return names.length > 4 ? `${names.slice(0, 4).join("、")} 等 ${names.length} 条` : names.join("、") || "未匹配素材";
}

const today = shanghaiDate();
const effectiveTaskStatus = (task) => {
  if (task.actualEnd) return "completed";
  if (["not_started", "in_progress", "waiting", "completed"].includes(task.statusOverride)) return task.statusOverride;
  if (task.end < today) return "completed";
  if (task.start <= today && task.end >= today) return "in_progress";
  return "not_started";
};
const stateResponse = await fetch(`${process.env.SUPABASE_URL}/rest/v1/workbench_state?id=eq.main&select=payload`, { headers: supabaseHeaders });
if (!stateResponse.ok) throw new Error(`Supabase state request failed: ${stateResponse.status}`);
const rows = await stateResponse.json();
const payload = rows[0]?.payload;
if (!payload) throw new Error("Supabase workbench payload is empty");

const projects = new Map((payload.projects || []).map((project) => [project.id, project]));
const materials = Array.isArray(payload.materials) ? payload.materials : [];
const tasks = Array.isArray(payload.tasks) ? payload.tasks : [];
const todayTasks = tasks.filter((task) => !task.actualEnd && effectiveTaskStatus(task) !== "completed" && task.end === today);
const overdueTasks = tasks
  .filter((task) => {
    const project = projects.get(task.project);
    return project?.status !== "completed" && !project?.archived && task.end < today && effectiveTaskStatus(task) !== "completed";
  })
  .sort((a, b) => a.end.localeCompare(b.end));
const followUps = materials.filter((material) => material.followUpType && material.followUpType !== "none" && material.followUpDate === today);

const lines = [`📌 项目排期提醒｜${today}`, `━━━━━━━━━━━━`];
const addTaskLines = (title, list, limit = 5) => {
  if (!list.length) return;
  const icon = title.includes("逾期") ? "🚨" : "📅";
  lines.push(``, `${icon} ${title}｜共 ${list.length} 项`);
  for (const [index, task] of list.slice(0, limit).entries()) {
    const project = projects.get(task.project);
    const suffix = task.end < today ? ` · 逾期 ${dateDiff(task.end, today)} 天` : "";
    lines.push(`${index + 1}. ${project?.name || task.project}｜${taskMaterials(task, materials)}｜${task.name}${suffix}`);
  }
  if (list.length > limit) lines.push(`↳ 其余 ${list.length - limit} 项请打开工作台查看`);
};
addTaskLines("今日节点", todayTasks);
addTaskLines("重点逾期节点", overdueTasks);
if (followUps.length) {
  lines.push("", `🔔 今日待跟进｜共 ${followUps.length} 项`);
  for (const [index, material] of followUps.slice(0, 5).entries()) {
    const project = projects.get(material.project);
    lines.push(`${index + 1}. ${project?.name || material.project}｜${material.name}｜${material.followUpNote || "请及时跟进"}`);
  }
  if (followUps.length > 5) lines.push(`↳ 其余 ${followUps.length - 5} 项请打开工作台查看`);
}
if (!todayTasks.length && !overdueTasks.length && !followUps.length) lines.push("", "✅ 今日暂无到期或待跟进事项。");

const tokenResponse = await fetch("https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal", {
  method: "POST",
  headers: jsonHeaders,
  body: JSON.stringify({ app_id: process.env.FEISHU_APP_ID, app_secret: process.env.FEISHU_APP_SECRET }),
});
if (!tokenResponse.ok) throw new Error(`Feishu token request failed: ${tokenResponse.status}`);
const token = await tokenResponse.json();
if (token.code !== 0 || !token.tenant_access_token) throw new Error(`Feishu token error: ${JSON.stringify(token)}`);

const messageResponse = await fetch("https://open.feishu.cn/open-apis/im/v1/messages?receive_id_type=open_id", {
  method: "POST",
  headers: { ...jsonHeaders, Authorization: `Bearer ${token.tenant_access_token}` },
  body: JSON.stringify({
    receive_id: process.env.FEISHU_OPEN_ID,
    msg_type: "text",
    content: JSON.stringify({ text: lines.join("\n") }),
  }),
});
const messageBody = await messageResponse.text();
if (!messageResponse.ok) throw new Error(`Feishu message request failed: ${messageResponse.status} ${messageBody}`);
const message = JSON.parse(messageBody);
if (message.code !== 0) throw new Error(`Feishu message error: ${JSON.stringify(message)}`);
console.log(`Sent Feishu reminder for ${today}: ${todayTasks.length} due, ${overdueTasks.length} overdue, ${followUps.length} follow-ups.`);
