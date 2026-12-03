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
  return names.join("、") || "未匹配素材";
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
const projectTitle = (project, fallback) => {
  const name = project?.name || fallback;
  return name.startsWith("【") ? name : `【${name}】`;
};
const addTaskLines = (title, list) => {
  if (!list.length) return;
  const icon = title.includes("逾期") ? "🚨" : "📅";
  lines.push(``, `${icon} ${title}｜共 ${list.length} 项`);
  const grouped = new Map();
  for (const task of list) {
    const key = task.project || "unknown";
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(task);
  }
  for (const [projectId, projectTasks] of grouped) {
    const project = projects.get(projectId);
    lines.push(``, `**${projectTitle(project, projectId)}**`);
    for (const task of projectTasks) {
      const suffix = task.end < today ? ` · 逾期 ${dateDiff(task.end, today)} 天` : "";
      lines.push(`- ${taskMaterials(task, materials)}｜${task.name}${suffix}`);
    }
  }
};
addTaskLines("今日节点", todayTasks);
addTaskLines("重点逾期节点", overdueTasks);
if (followUps.length) {
  lines.push("", `🔔 今日待跟进｜共 ${followUps.length} 项`);
  const grouped = new Map();
  for (const material of followUps) {
    const key = material.project || "unknown";
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(material);
  }
  for (const [projectId, projectMaterials] of grouped) {
    const project = projects.get(projectId);
    lines.push(``, `**${projectTitle(project, projectId)}**`);
    for (const material of projectMaterials) {
      lines.push(`- ${material.name}｜${material.followUpNote || "请及时跟进"}`);
    }
  }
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

const sendText = async (text) => {
  const messageResponse = await fetch("https://open.feishu.cn/open-apis/im/v1/messages?receive_id_type=open_id", {
    method: "POST",
    headers: { ...jsonHeaders, Authorization: `Bearer ${token.tenant_access_token}` },
    body: JSON.stringify({
      receive_id: process.env.FEISHU_OPEN_ID,
      msg_type: "post",
      content: JSON.stringify({ zh_cn: { title: `项目排期提醒｜${today}`, content: [[{ tag: "md", text }]] } }),
    }),
  });
  const messageBody = await messageResponse.text();
  if (!messageResponse.ok) throw new Error(`Feishu message request failed: ${messageResponse.status} ${messageBody}`);
  const message = JSON.parse(messageBody);
  if (message.code !== 0) throw new Error(`Feishu message error: ${JSON.stringify(message)}`);
};

// Feishu 单条文本有长度上限；按完整条目拆分，既不截断，也不把一个条目拆开。
const chunks = [];
let chunk = "";
for (const line of lines) {
  const next = chunk ? `${chunk}\n${line}` : line;
  if (next.length > 7000 && chunk) {
    chunks.push(chunk);
    chunk = line;
  } else {
    chunk = next;
  }
}
if (chunk) chunks.push(chunk);
for (const [index, text] of chunks.entries()) {
  await sendText(chunks.length > 1 ? `${text}\n\n（第 ${index + 1}/${chunks.length} 条）` : text);
}
console.log(`Sent Feishu reminder for ${today}: ${todayTasks.length} due, ${overdueTasks.length} overdue, ${followUps.length} follow-ups in ${chunks.length} message(s).`);
