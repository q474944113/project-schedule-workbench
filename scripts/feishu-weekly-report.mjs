const required = ["FEISHU_APP_ID", "FEISHU_APP_SECRET", "FEISHU_OPEN_ID", "SUPABASE_URL", "SUPABASE_KEY"];
for (const name of required) if (!process.env[name]) throw new Error(`Missing environment variable: ${name}`);

const headers = { "Content-Type": "application/json" };
const supabaseHeaders = { apikey: process.env.SUPABASE_KEY, Authorization: `Bearer ${process.env.SUPABASE_KEY}` };
const parts = (date) => Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date).map(({ type, value }) => [type, value]));
const isoDate = (date) => { const p = parts(date); return `${p.year}-${p.month}-${p.day}`; };
const parse = (value) => new Date(`${value}T00:00:00Z`);
const addDays = (value, days) => { const date = parse(value); date.setUTCDate(date.getUTCDate() + days); return date.toISOString().slice(0, 10); };
const today = isoDate(new Date());
const weekday = parse(today).getUTCDay();
const weekStart = addDays(today, weekday === 0 ? -6 : 1 - weekday);
const weekEnd = addDays(weekStart, 6);
const nextWeekStart = addDays(weekEnd, 1);
const nextWeekEnd = addDays(nextWeekStart, 6);
const inRange = (value, start, end) => Boolean(value && value >= start && value <= end);
const typeNames = { twoD: "2D", threeD: "3D", twoDIteration: "2D迭代", threeDIteration: "3D迭代", video: "视频", videoIteration: "视频迭代", unclassified: "未分类" };
const materialType = (material) => typeNames[material.assetType] || "未分类";
const taskMaterialIds = (task) => [...new Set(Array.isArray(task.materialIds) ? task.materialIds : task.materialId ? [task.materialId] : [])];
const typeCounts = (items) => items.reduce((result, item) => { const type = materialType(item); result[type] = (result[type] || 0) + 1; return result; }, {});
const formatTypeCounts = (counts) => Object.entries(counts).map(([type, count]) => `${type}-${count}条`).join("、");
const formatNames = (items, limit = 20) => {
  const names = [...new Set(items.map((item) => typeof item === "string" ? item : item.name).filter(Boolean))];
  if (!names.length) return "无";
  return `${names.slice(0, limit).join("、")}${names.length > limit ? ` 等 ${names.length - limit} 条` : ""}`;
};
const effectiveTaskStatus = (task, date = today) => {
  if (task.actualEnd) return "completed";
  if (["not_started", "in_progress", "waiting", "completed"].includes(task.statusOverride)) return task.statusOverride;
  if (task.end < date) return "completed";
  if (task.start <= date && task.end >= date) return "in_progress";
  return "not_started";
};

const stateResponse = await fetch(`${process.env.SUPABASE_URL}/rest/v1/workbench_state?id=eq.main&select=payload`, { headers: supabaseHeaders });
if (!stateResponse.ok) throw new Error(`Supabase state request failed: ${stateResponse.status}`);
const rows = await stateResponse.json();
const payload = rows[0]?.payload;
if (!payload) throw new Error("Supabase workbench payload is empty");
const projects = (payload.projects || []).filter((project) => !project.archived);
const materials = Array.isArray(payload.materials) ? payload.materials : [];
const tasks = Array.isArray(payload.tasks) ? payload.tasks : [];
const lines = [`📊 本周项目情况｜${weekStart}～${weekEnd}`, `━━━━━━━━━━━━`];
const weeklyTotalMaterials = new Map();
const deliveredTotalMaterials = new Map();
const activeTotalMaterials = new Map();
const weeklyMaterialNames = [];
const deliveredMaterialNames = [];
const activeMaterialNames = [];
let weeklyTotalNodes = 0;
let nextWeekTotalNodes = 0;

for (const project of projects) {
  const projectMaterials = materials.filter((item) => item.project === project.id);
  const projectTasks = tasks.filter((task) => task.project === project.id);
  const weeklyTasks = projectTasks.filter((task) => task.start <= weekEnd && task.end >= weekStart);
  const completedThisWeek = projectTasks.filter((task) => inRange(task.actualEnd, weekStart, weekEnd));
  const weeklyIds = new Set(weeklyTasks.flatMap(taskMaterialIds));
  const deliveredIds = new Set(completedThisWeek.flatMap(taskMaterialIds));
  const weeklyMaterials = projectMaterials.filter((item) => weeklyIds.has(item.id));
  const deliveredMaterials = projectMaterials.filter((item) => deliveredIds.has(item.id));
  const activeMaterials = weeklyMaterials.filter((item) => item.status !== "completed" && item.statusOverride !== "completed");
  const activeTypes = [...new Set(activeMaterials.map(materialType))];
  const nextTasks = projectTasks.filter((task) => task.start >= nextWeekStart && task.start <= nextWeekEnd).sort((a, b) => a.start.localeCompare(b.start));
  const risks = projectMaterials.filter((item) => item.risk || (item.followUpDate && item.followUpDate <= weekEnd && item.followUpType !== "none"));
  if (!projectMaterials.length && !projectTasks.length) continue;
  weeklyTotalNodes += weeklyTasks.length;
  nextWeekTotalNodes += nextTasks.length;
  for (const [type, count] of Object.entries(typeCounts(weeklyMaterials))) weeklyTotalMaterials.set(type, (weeklyTotalMaterials.get(type) || 0) + count);
  for (const [type, count] of Object.entries(typeCounts(deliveredMaterials))) deliveredTotalMaterials.set(type, (deliveredTotalMaterials.get(type) || 0) + count);
  for (const [type, count] of Object.entries(typeCounts(activeMaterials))) activeTotalMaterials.set(type, (activeTotalMaterials.get(type) || 0) + count);
  weeklyMaterialNames.push(...weeklyMaterials);
  deliveredMaterialNames.push(...deliveredMaterials);
  activeMaterialNames.push(...activeMaterials);
  lines.push("", `【${project.name}】`);
  if (weeklyMaterials.length) lines.push(`- 📦 本周总量：${weeklyMaterials.length} 条（${formatTypeCounts(typeCounts(weeklyMaterials))}）`);
  if (deliveredMaterials.length || completedThisWeek.length) lines.push(`- ✅ 本周完成：${deliveredMaterials.length ? `${deliveredMaterials.length} 条（${formatTypeCounts(typeCounts(deliveredMaterials))}）` : `${completedThisWeek.length} 个节点`}`);
  if (deliveredMaterials.length) lines.push(`  素材：${formatNames(deliveredMaterials, 10)}`);
  if (activeMaterials.length) lines.push(`- 🔧 制作中：${activeMaterials.length} 条（${activeTypes.join("、")}）`);
  if (activeMaterials.length) lines.push(`  素材：${formatNames(activeMaterials, 10)}`);
  if (nextTasks.length) lines.push(`- 📅 下周计划：${nextTasks.length} 个节点`);
  if (nextTasks.length) lines.push(`  节点：${nextTasks.slice(0, 5).map((task) => task.name).join("、")}${nextTasks.length > 5 ? " 等" : ""}`);
  if (risks.length) lines.push(`- ⚠️ 风险／待跟进：${risks.length} 项`);
  if (risks.length) {
    for (const item of risks.slice(0, 5)) {
      const detail = item.risk || item.followUpNote || "请及时跟进";
      lines.push(`  • ${item.name}｜${detail}`);
    }
    if (risks.length > 5) lines.push(`  ↳ 其余 ${risks.length - 5} 项请打开工作台查看`);
  }
  if (!completedThisWeek.length && !activeMaterials.length && !nextTasks.length && !risks.length) lines.push("- ✅ 本周无新增异常");
}

if (lines.length > 2) {
  const totalWeekly = [...weeklyTotalMaterials.values()].reduce((sum, count) => sum + count, 0);
  const totalDelivered = [...deliveredTotalMaterials.values()].reduce((sum, count) => sum + count, 0);
  const totalActive = [...activeTotalMaterials.values()].reduce((sum, count) => sum + count, 0);
  lines.splice(2, 0, "", `📦 本周总量：${totalWeekly} 条素材（${formatTypeCounts(Object.fromEntries(weeklyTotalMaterials)) || "无"}）`, `  素材：${formatNames(weeklyMaterialNames)}`, `✅ 本周完成：${totalDelivered} 条素材（${formatTypeCounts(Object.fromEntries(deliveredTotalMaterials)) || "无"}）`, `  素材：${formatNames(deliveredMaterialNames)}`, `🔧 当前制作中：${totalActive} 条素材（${formatTypeCounts(Object.fromEntries(activeTotalMaterials)) || "无"}）`, `  素材：${formatNames(activeMaterialNames)}`, `📅 下周排期：${nextWeekTotalNodes} 个节点`, "");
} else lines.push("", "✅ 本周暂无项目进度变化。");
lines.push("", "如需查看具体素材和节点，请打开工作台。");

const tokenResponse = await fetch("https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal", { method: "POST", headers, body: JSON.stringify({ app_id: process.env.FEISHU_APP_ID, app_secret: process.env.FEISHU_APP_SECRET }) });
if (!tokenResponse.ok) throw new Error(`Feishu token request failed: ${tokenResponse.status}`);
const token = await tokenResponse.json();
if (token.code !== 0 || !token.tenant_access_token) throw new Error(`Feishu token error: ${JSON.stringify(token)}`);
const messageResponse = await fetch("https://open.feishu.cn/open-apis/im/v1/messages?receive_id_type=open_id", { method: "POST", headers: { ...headers, Authorization: `Bearer ${token.tenant_access_token}` }, body: JSON.stringify({ receive_id: process.env.FEISHU_OPEN_ID, msg_type: "text", content: JSON.stringify({ text: lines.join("\n") }) }) });
const messageBody = await messageResponse.text();
if (!messageResponse.ok) throw new Error(`Feishu message request failed: ${messageResponse.status} ${messageBody}`);
const message = JSON.parse(messageBody);
if (message.code !== 0) throw new Error(`Feishu message error: ${JSON.stringify(message)}`);
console.log(`Sent weekly Feishu report for ${weekStart} to ${weekEnd}.`);
