const API_HOST = "http://localhost:3000";
const API_BASE = `${API_HOST}/api/v1`;
const LOCAL_PROJECT_KEY = "dd_workbench_project_id";

const fileInput = document.getElementById("fileInput");
const reportDepthSelect = document.getElementById("reportDepthSelect");
const fileList = document.getElementById("fileList");
const startAnalyzeBtn = document.getElementById("startAnalyzeBtn");
const resetProjectBtn = document.getElementById("resetProjectBtn");
const runStatus = document.getElementById("runStatus");
const timelineList = document.getElementById("timelineList");
const reportPreview = document.getElementById("reportPreview");
const previewTag = document.getElementById("previewTag");
const feedbackInput = document.getElementById("feedbackInput");
const applyFeedbackBtn = document.getElementById("applyFeedbackBtn");
const completeBtn = document.getElementById("completeBtn");
const progressLabel = document.getElementById("progressLabel");
const progressBarFill = document.getElementById("progressBarFill");
const reasoningList = document.getElementById("reasoningList");

const STAGE_TEXT_MAP = {
  queued: "任务已排队",
  collecting_inputs: "收集输入材料",
  extracting_evidence: "提取证据",
  building_report: "生成尽调报告",
  done: "任务完成",
  failed: "任务失败"
};

const REPORT_DEPTH_LABEL_MAP = {
  standard: "标准版",
  deep: "深度版",
  ic: "投委会版"
};

const state = {
  projectId: null,
  project: null,
  files: [],
  versions: [],
  selectedVersionId: null,
  runMode: "mock",
  reportDepth: "deep",
  busy: false
};

function normalizeReportDepth(value) {
  const v = String(value || "").trim().toLowerCase();
  if (["standard", "deep", "ic"].includes(v)) return v;
  return "deep";
}

function getReportDepthLabel(value) {
  const key = normalizeReportDepth(value);
  return REPORT_DEPTH_LABEL_MAP[key] || REPORT_DEPTH_LABEL_MAP.deep;
}

function getStageText(stage) {
  return STAGE_TEXT_MAP[stage] || String(stage || "未知阶段");
}

function formatTime(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString();
}

function clampPercent(value) {
  const n = Number(value || 0);
  if (n < 0) return 0;
  if (n > 100) return 100;
  return Math.round(n);
}

function setStatus(text) {
  const modeLabel = state.runMode === "live" ? "live" : "mock";
  runStatus.textContent = `状态：${text} | 模式：${modeLabel} | 深度：${getReportDepthLabel(state.reportDepth)}`;
}

function setProgress(progress, stage) {
  const pct = clampPercent(progress);
  progressBarFill.style.width = `${pct}%`;
  progressLabel.textContent = `${pct}% | ${getStageText(stage)}`;
}

function renderReasoning(logs, currentStage) {
  const rows = Array.isArray(logs) ? logs : [];
  reasoningList.innerHTML = "";

  if (!rows.length) {
    reasoningList.innerHTML = '<p class="placeholder">当前无阶段日志。</p>';
    return;
  }

  rows.forEach((x) => {
    const row = document.createElement("div");
    row.className = "reasoning-item";
    row.innerHTML = `
      <div class="reasoning-meta">${formatTime(x.at)} | ${getStageText(x.stage)}</div>
      <div class="reasoning-text">${x.message || getStageText(x.stage)}</div>
    `;
    reasoningList.appendChild(row);
  });

  if (currentStage) {
    const current = document.createElement("div");
    current.className = "reasoning-current";
    current.textContent = `当前阶段：${getStageText(currentStage)}`;
    reasoningList.appendChild(current);
  }
  reasoningList.scrollTop = reasoningList.scrollHeight;
}

function setButtonsBusy(busy) {
  state.busy = !!busy;
  startAnalyzeBtn.disabled = state.busy || !state.files.length;
  applyFeedbackBtn.disabled = state.busy || !state.versions.length;
  completeBtn.disabled = state.busy || !state.versions.length;
  resetProjectBtn.disabled = state.busy;
  fileInput.disabled = state.busy;
  if (reportDepthSelect) reportDepthSelect.disabled = state.busy;

  const deleteButtons = fileList.querySelectorAll(".file-remove");
  deleteButtons.forEach((btn) => {
    btn.disabled = state.busy;
  });
}

async function apiGet(path) {
  const res = await fetch(`${API_BASE}${path}`);
  const body = await res.json();
  if (!res.ok || body.code !== 0) throw new Error(body.message || "请求失败");
  return body.data;
}

async function apiPost(path, payload) {
  const res = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload || {})
  });
  const body = await res.json();
  if (!res.ok || body.code !== 0) throw new Error(body.message || "请求失败");
  return body.data;
}

async function apiDelete(path) {
  const res = await fetch(`${API_BASE}${path}`, { method: "DELETE" });
  const body = await res.json();
  if (!res.ok || body.code !== 0) throw new Error(body.message || "请求失败");
  return body.data;
}

async function apiUploadFile(projectId, file, sourceType = "upload_material", materialType = "other") {
  const form = new FormData();
  form.append("file", file);
  form.append("source_type", sourceType);
  form.append("material_type", materialType);

  const res = await fetch(`${API_BASE}/projects/${projectId}/files`, {
    method: "POST",
    body: form
  });
  const body = await res.json();
  if (!res.ok || body.code !== 0) throw new Error(body.message || "上传失败");
  return body.data;
}

async function loadReadiness() {
  const data = await apiGet("/system/readiness");
  const mode = data?.readiness?.run_mode;
  state.runMode = mode === "live_ready" ? "live" : "mock";
}

async function ensureProject() {
  const localId = localStorage.getItem(LOCAL_PROJECT_KEY);
  if (localId) {
    try {
      const { project } = await apiGet(`/projects/${localId}`);
      state.projectId = project.id;
      state.project = project;
      return;
    } catch (_e) {
      localStorage.removeItem(LOCAL_PROJECT_KEY);
    }
  }

  const data = await apiPost("/projects", {
    project_name: "默认尽调项目",
    company_name: "待识别公司"
  });
  state.projectId = data.project_id;
  state.project = data.project;
  localStorage.setItem(LOCAL_PROJECT_KEY, data.project_id);
}

function renderFiles() {
  if (!state.files.length) {
    fileList.classList.add("empty");
    fileList.textContent = "暂无上传文件";
    setButtonsBusy(state.busy);
    return;
  }

  fileList.classList.remove("empty");
  fileList.innerHTML = "";

  state.files.forEach((f) => {
    const row = document.createElement("div");
    row.className = "file-item";

    const name = document.createElement("span");
    name.className = "file-name";
    name.textContent = f.file_name;

    const removeBtn = document.createElement("button");
    removeBtn.className = "file-remove";
    removeBtn.textContent = "删除";
    removeBtn.disabled = state.busy;
    removeBtn.addEventListener("click", async () => {
      await deleteFile(f.id, f.file_name);
    });

    row.appendChild(name);
    row.appendChild(removeBtn);
    fileList.appendChild(row);
  });

  setButtonsBusy(state.busy);
}

function renderTimeline() {
  timelineList.innerHTML = "";
  if (!state.versions.length) {
    const li = document.createElement("li");
    li.className = "timeline-item";
    li.innerHTML = '<div class="timeline-version">暂无版本</div><div class="timeline-time">点击“开始分析”生成首个版本</div>';
    timelineList.appendChild(li);
    return;
  }

  state.versions.forEach((v) => {
    const li = document.createElement("li");
    li.className = `timeline-item ${state.selectedVersionId === v.version_id ? "active" : ""}`;
    li.innerHTML = `
      <div class="timeline-version">版本 v${v.version_no}</div>
      <div class="timeline-time">${new Date(v.created_at).toLocaleString()} | ${v.run_mode || "mock"} | ${getReportDepthLabel(v.report_depth)}</div>
    `;
    li.addEventListener("click", async () => {
      state.selectedVersionId = v.version_id;
      renderTimeline();
      await loadVersionDetail(v.version_id);
    });
    timelineList.appendChild(li);
  });
}

function renderPreviewMarkdown(markdown) {
  if (!markdown) {
    previewTag.textContent = "未生成版本";
    reportPreview.innerHTML = '<p class="placeholder">分析完成后，这里会显示报告内容。</p>';
    return;
  }
  reportPreview.textContent = markdown;
}

async function loadFiles() {
  const data = await apiGet(`/projects/${state.projectId}/files`);
  state.files = data.items || [];
  renderFiles();
}

async function loadVersions() {
  const data = await apiGet(`/projects/${state.projectId}/versions`);
  state.versions = data.items || [];
  if (state.versions.length) {
    if (!state.selectedVersionId) state.selectedVersionId = state.versions[0].version_id;
  } else {
    state.selectedVersionId = null;
  }
  renderTimeline();
}

async function loadVersionDetail(versionId) {
  if (!versionId) {
    renderPreviewMarkdown("");
    return;
  }
  const data = await apiGet(`/projects/${state.projectId}/versions/${versionId}`);
  const version = data.version;
  const mode = version.run_mode || "mock";
  state.reportDepth = normalizeReportDepth(version.report_depth);
  if (reportDepthSelect) reportDepthSelect.value = state.reportDepth;
  previewTag.textContent = `当前预览：v${version.version_no} | ${mode} | ${getReportDepthLabel(state.reportDepth)}`;
  renderPreviewMarkdown(version.report_markdown || "");
}

async function pollTask(taskId) {
  return new Promise((resolve, reject) => {
    const timer = setInterval(async () => {
      try {
        const data = await apiGet(`/projects/${state.projectId}/tasks/${taskId}`);
        const task = data.task;
        state.runMode = task.run_mode === "live" ? "live" : "mock";
        state.reportDepth = normalizeReportDepth(task.report_depth);
        if (reportDepthSelect) reportDepthSelect.value = state.reportDepth;

        setProgress(task.progress, task.current_stage);
        renderReasoning(task.stage_logs || [], task.current_stage);
        setStatus(`执行中：${getStageText(task.current_stage)}`);

        if (task.status === "succeeded") {
          clearInterval(timer);
          resolve(task);
        } else if (task.status === "failed") {
          clearInterval(timer);
          reject(new Error(task.error_message || "任务失败"));
        }
      } catch (err) {
        clearInterval(timer);
        reject(err);
      }
    }, 1000);
  });
}

async function deleteFile(fileId, fileName) {
  if (state.busy) return;
  const ok = window.confirm(`确定删除文件：${fileName}？`);
  if (!ok) return;

  setButtonsBusy(true);
  setStatus("删除文件中...");
  try {
    await apiDelete(`/projects/${state.projectId}/files/${fileId}`);
    await loadFiles();
    setStatus("文件已删除");
  } catch (err) {
    setStatus("删除失败");
    alert(`删除文件失败：${err.message}`);
  } finally {
    setButtonsBusy(false);
  }
}

async function runAnalyze() {
  if (!state.files.length) {
    alert("请先上传文件。");
    return;
  }

  setButtonsBusy(true);
  setProgress(2, "queued");
  renderReasoning([], "queued");
  setStatus("提交分析任务中...");
  try {
    await loadReadiness();
    const data = await apiPost(`/projects/${state.projectId}/analysis/start`, {
      template_version: "v1",
      ruleset_version: "v1",
      report_depth: normalizeReportDepth(state.reportDepth)
    });
    if (data.run_mode) {
      state.runMode = data.run_mode;
    }
    if (data.report_depth) {
      state.reportDepth = normalizeReportDepth(data.report_depth);
      if (reportDepthSelect) reportDepthSelect.value = state.reportDepth;
    }

    await pollTask(data.task_id);
    await loadVersions();
    if (state.versions.length) {
      state.selectedVersionId = state.versions[0].version_id;
      await loadVersionDetail(state.selectedVersionId);
    }
    setProgress(100, "done");
    setStatus("分析完成");
  } catch (err) {
    setProgress(100, "failed");
    setStatus("分析失败");
    alert(`分析失败：${err.message}`);
  } finally {
    setButtonsBusy(false);
  }
}

async function runIterate() {
  const feedback = feedbackInput.value.trim();
  if (!feedback) {
    alert("请先输入修改意见。");
    return;
  }
  if (!state.selectedVersionId) {
    alert("请先选择一个版本。");
    return;
  }

  setButtonsBusy(true);
  setProgress(2, "queued");
  renderReasoning([], "queued");
  setStatus("提交迭代任务中...");
  try {
    await loadReadiness();
    const data = await apiPost(`/projects/${state.projectId}/iterations`, {
      base_version_id: state.selectedVersionId,
      feedback,
      report_depth: normalizeReportDepth(state.reportDepth)
    });
    if (data.run_mode) {
      state.runMode = data.run_mode;
    }
    if (data.report_depth) {
      state.reportDepth = normalizeReportDepth(data.report_depth);
      if (reportDepthSelect) reportDepthSelect.value = state.reportDepth;
    }

    await pollTask(data.task_id);
    await loadVersions();
    if (state.versions.length) {
      state.selectedVersionId = state.versions[0].version_id;
      await loadVersionDetail(state.selectedVersionId);
    }
    feedbackInput.value = "";
    setProgress(100, "done");
    setStatus("迭代完成");
  } catch (err) {
    setProgress(100, "failed");
    setStatus("迭代失败");
    alert(`迭代失败：${err.message}`);
  } finally {
    setButtonsBusy(false);
  }
}

async function runCompleteAndDownload() {
  if (!state.selectedVersionId) {
    alert("请先生成并选择一个版本。");
    return;
  }

  setButtonsBusy(true);
  setStatus("生成 DOCX 报告中...");
  try {
    const data = await apiPost(`/projects/${state.projectId}/complete`, {
      version_id: state.selectedVersionId
    });
    const url = `${API_HOST}${data.download_url}`;
    window.location.href = url;
    setStatus("终稿已生成，可下载 DOCX");
  } catch (err) {
    setStatus("生成失败");
    alert(`生成 DOCX 失败：${err.message}`);
  } finally {
    setButtonsBusy(false);
  }
}

async function runResetProject() {
  if (state.busy) return;
  const ok = window.confirm("确定重置当前项目吗？重置后将清空已上传文件、版本和报告。");
  if (!ok) return;

  setButtonsBusy(true);
  setStatus("重置项目中...");
  try {
    await apiPost(`/projects/${state.projectId}/reset`, {});
    state.files = [];
    state.versions = [];
    state.selectedVersionId = null;
    state.reportDepth = "deep";
    if (reportDepthSelect) reportDepthSelect.value = state.reportDepth;
    feedbackInput.value = "";
    setProgress(0, "queued");
    renderReasoning([], "queued");
    renderPreviewMarkdown("");
    previewTag.textContent = "未生成版本";
    await loadFiles();
    await loadVersions();
    setStatus("已重置，可开始下一个项目");
  } catch (err) {
    setStatus("重置失败");
    alert(`重置失败：${err.message}`);
  } finally {
    setButtonsBusy(false);
  }
}

async function uploadSelectedFiles(fileObjs) {
  if (!fileObjs.length) return;
  setButtonsBusy(true);
  setStatus("上传中...");
  try {
    for (const file of fileObjs) {
      await apiUploadFile(state.projectId, file, "upload_material", "other");
    }
    await loadFiles();
    setStatus("上传完成，待分析");
  } catch (err) {
    setStatus("上传失败");
    alert(`上传失败：${err.message}`);
  } finally {
    setButtonsBusy(false);
    fileInput.value = "";
  }
}

fileInput.addEventListener("change", async (e) => {
  const selected = Array.from(e.target.files || []);
  await uploadSelectedFiles(selected);
});

if (reportDepthSelect) {
  state.reportDepth = normalizeReportDepth(reportDepthSelect.value);
  reportDepthSelect.addEventListener("change", () => {
    state.reportDepth = normalizeReportDepth(reportDepthSelect.value);
    setStatus("已切换报告深度，点击“开始分析”或“根据意见继续分析”生效");
  });
}

startAnalyzeBtn.addEventListener("click", runAnalyze);
applyFeedbackBtn.addEventListener("click", runIterate);
completeBtn.addEventListener("click", runCompleteAndDownload);
resetProjectBtn.addEventListener("click", runResetProject);

async function bootstrap() {
  try {
    setStatus("初始化中...");
    setProgress(0, "queued");
    renderReasoning([], "queued");
    await loadReadiness();
    await ensureProject();
    await loadFiles();
    await loadVersions();
    if (state.selectedVersionId) {
      await loadVersionDetail(state.selectedVersionId);
      setStatus("已加载历史版本");
    } else {
      renderPreviewMarkdown("");
      setStatus("待分析");
    }
    setButtonsBusy(false);
  } catch (err) {
    setStatus("初始化失败");
    alert(`初始化失败：${err.message}\n请先启动后端服务（npm start）。`);
  }
}

bootstrap();
