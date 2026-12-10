const state = {
  data: null,
  tab: "office",
  styleMode: "clay",
  motion: true,
  taskFilter: "active",
  directiveFilter: "all",
  selectedRoom: "chief",
  userMemos: JSON.parse(localStorage.getItem("seungkwon_hq_memos") || "[]"),
  localDirectives: JSON.parse(localStorage.getItem("seungkwon_hq_directives") || "[]"),
  localReports: JSON.parse(localStorage.getItem("seungkwon_hq_reports") || "[]"),
  // 브라우저 알림: 켜짐 여부 + 이미 본 보고·지시 id 추적
  notifyOn: localStorage.getItem("seungkwon_hq_notify") === "on",
  seenIds: new Set(JSON.parse(localStorage.getItem("seungkwon_hq_seen") || "[]")),
  seenInitialized: false,
  unseenCount: 0,
  baseTitle: document.title,
};

let autoRefreshTimer = null;

function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function directiveBadgeClass(status) {
  if (status === "완료") return "online";
  if (status === "진행중") return "progress";
  if (status === "심사중") return "standby";
  return "paused"; // 대기
}

function mergedDirectives() {
  const fromJson = (state.data?.directives || []).map((d) => ({ ...d, source: "json" }));
  const local = state.localDirectives.map((d) => ({ ...d, source: "local" }));
  return [...fromJson, ...local];
}

function renderDirectives() {
  const listEl = document.getElementById("directive-list");
  if (!listEl) return;
  const all = mergedDirectives();
  const filtered =
    state.directiveFilter === "all" ? all : all.filter((d) => d.status === state.directiveFilter);

  document.getElementById("directive-count").textContent = `${filtered.length}건 / 전체 ${all.length}건`;
  const syncEl = document.getElementById("directive-sync-time");
  if (syncEl) syncEl.textContent = (state.data?.updated_at || "").slice(5, 16) || "-";

  if (filtered.length === 0) {
    listEl.innerHTML = `<article class="item-card"><p class="item-desc">해당 상태의 지시가 없어요. 위 필터를 바꾸거나 새 지시를 등록해 보세요.</p></article>`;
    return;
  }

  listEl.innerHTML = filtered
    .map(
      (d) => `
      <article class="directive-card">
        <div class="item-top">
          <h3 class="item-title">${escapeHtml(d.title)}</h3>
          <span class="badge ${directiveBadgeClass(d.status)}">${escapeHtml(d.status)}</span>
        </div>
        <div class="item-meta">
          <span>👤 ${escapeHtml(d.owner)}</span>
          <span>🕒 ${escapeHtml(d.updated_at)}</span>
          ${d.source === "local" ? `<span class="badge local-only">이 기기에만 있음</span>` : ""}
        </div>
        <div class="progress-track" role="progressbar" aria-valuenow="${d.progress}" aria-valuemin="0" aria-valuemax="100">
          <div class="progress-fill" style="width: ${Math.max(0, Math.min(100, d.progress))}%"></div>
        </div>
        <div class="directive-progress-text">${d.progress}% 진행</div>
        ${d.detail ? `<p class="item-desc">${escapeHtml(d.detail)}</p>` : ""}
      </article>
    `
    )
    .join("");
}

function saveLocalDirectives() {
  localStorage.setItem("seungkwon_hq_directives", JSON.stringify(state.localDirectives));
}

function reportLevelBadgeClass(level) {
  if (level === "긴급") return "level-urgent";
  if (level === "주의") return "level-warn";
  return "level-info"; // 정보
}

function mergedReports() {
  const fromJson = (state.data?.reports || []).map((r) => ({ ...r, source: "json" }));
  const local = state.localReports.map((r) => ({ ...r, source: "local" }));
  // 최신순 정렬 (시간 내림차순, 같은 시간이면 기존 순서 유지)
  return [...fromJson, ...local].sort((a, b) => String(b.time || "").localeCompare(String(a.time || "")));
}

function renderReports() {
  const listEl = document.getElementById("report-list");
  if (!listEl) return;
  const all = mergedReports();

  document.getElementById("report-count").textContent = `${all.length}건`;

  if (all.length === 0) {
    listEl.innerHTML = `<article class="item-card"><p class="item-desc">아직 보고가 없어요. 아래에서 새 보고를 등록해 보세요.</p></article>`;
    return;
  }

  listEl.innerHTML = all
    .map(
      (r) => `
      <article class="report-card">
        <div class="item-top">
          <h3 class="item-title">${escapeHtml(r.title)}</h3>
          <span class="badge ${reportLevelBadgeClass(r.level)}">${escapeHtml(r.level)}</span>
        </div>
        <div class="item-meta">
          <span>👤 ${escapeHtml(r.agent || "테무 비서")}</span>
          <span>🕒 ${escapeHtml(r.time)}</span>
          ${r.source === "local" ? `<span class="badge local-only">이 기기에만 있음</span>` : ""}
        </div>
        <p class="item-desc">${escapeHtml(r.detail)}</p>
      </article>
    `
    )
    .join("");
}

function saveLocalReports() {
  localStorage.setItem("seungkwon_hq_reports", JSON.stringify(state.localReports));
}

// ---- 브라우저 알림 (새 보고·지시 감지) ----
function saveSeenIds() {
  localStorage.setItem("seungkwon_hq_seen", JSON.stringify([...state.seenIds]));
}

function updateNotifyUI() {
  const btn = document.getElementById("notify-toggle");
  const statusEl = document.getElementById("notify-status");
  if (!btn || !statusEl) return;
  if (!("Notification" in window)) {
    btn.textContent = "🔔 알림 켜기";
    btn.disabled = true;
    statusEl.textContent = "이 브라우저는 알림을 지원하지 않아요";
    return;
  }
  btn.disabled = false;
  if (Notification.permission === "denied") {
    btn.textContent = "🔔 알림 꺼짐";
    statusEl.textContent = "브라우저 설정에서 알림을 허용해야 해요";
    return;
  }
  if (state.notifyOn && Notification.permission === "granted") {
    btn.textContent = "🔔 알림 켜짐";
    statusEl.textContent = "알림 켜짐 — 이 탭이 열려 있을 때 새 보고·지시를 알려줘요";
  } else {
    btn.textContent = "🔔 알림 켜기";
    statusEl.textContent = "알림 꺼짐 — 이 탭이 열려 있을 때 새 보고·지시를 알려줘요";
  }
}

function showToast(text) {
  const wrap = document.getElementById("toast-wrap");
  if (!wrap) return;
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = text;
  wrap.appendChild(el);
  setTimeout(() => el.remove(), 5000);
}

function updateTitleBadge() {
  document.title =
    state.unseenCount > 0 ? `(새 보고 ${state.unseenCount}건) ${state.baseTitle}` : state.baseTitle;
}

function notifyNewItems(newReports, newDirectives) {
  newReports.forEach((r) => {
    showToast(`📡 새 보고: ${r.title}`);
    if (state.notifyOn && "Notification" in window && Notification.permission === "granted") {
      try {
        new Notification("승권 본부 새 보고", { body: r.title });
      } catch (err) {
        /* 브라우저 알림 실패 시 토스트만 유지 */
      }
    }
  });
  newDirectives.forEach((d) => {
    showToast(`📋 새 지시: ${d.title}`);
    if (state.notifyOn && "Notification" in window && Notification.permission === "granted") {
      try {
        new Notification("승권 본부 새 지시", { body: d.title });
      } catch (err) {
        /* 브라우저 알림 실패 시 토스트만 유지 */
      }
    }
  });
  state.unseenCount += newReports.length + newDirectives.length;
  updateTitleBadge();
}

function detectNewItems() {
  const jsonReports = state.data?.reports || [];
  const jsonDirectives = state.data?.directives || [];
  if (!state.seenInitialized) {
    // 첫 로딩: 기존 항목을 전부 본 것으로 기록 (처음부터 알림 폭주 방지)
    [...jsonReports, ...jsonDirectives].forEach((item) => state.seenIds.add(item.id));
    state.localReports.forEach((r) => state.seenIds.add(r.id));
    state.localDirectives.forEach((d) => state.seenIds.add(d.id));
    state.seenInitialized = true;
    saveSeenIds();
    return;
  }
  const newReports = jsonReports.filter((r) => !state.seenIds.has(r.id));
  const newDirectives = jsonDirectives.filter((d) => !state.seenIds.has(d.id));
  [...newReports, ...newDirectives].forEach((item) => state.seenIds.add(item.id));
  if (newReports.length || newDirectives.length) saveSeenIds();
  if (newReports.length || newDirectives.length) notifyNewItems(newReports, newDirectives);
}

function formatDirectiveTime(date) {
  const p = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())} ${p(date.getHours())}:${p(date.getMinutes())}`;
}

function switchTab(tabId) {
  state.tab = tabId;
  document.querySelectorAll(".tab-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === tabId);
  });
  document.querySelectorAll(".tab-panel").forEach((p) => {
    p.classList.toggle("active", p.id === `tab-${tabId}`);
  });
  if (tabId === "directives") {
    // 지시보드를 열면 새 보고 확인으로 간주, 제목 배지 해제
    state.unseenCount = 0;
    updateTitleBadge();
  }
}

function updateRoomQuickCard(roomKey) {
  state.selectedRoom = roomKey;
  const d = state.data;
  const titleEl = document.getElementById("quick-title");
  const badgeEl = document.getElementById("quick-badge");
  const descEl = document.getElementById("quick-desc");
  const goBtn = document.getElementById("quick-go");

  if (!d) return;

  if (roomKey === "chief") {
    titleEl.textContent = "🎯 지휘실 · 뮤즈 본부장";
    badgeEl.textContent = "지휘 중";
    badgeEl.className = "badge online";
    descEl.textContent = `활성 스케줄 ${d.stats.active_schedules}개, 오늘 완료 ${d.stats.today_completed}건을 총괄하고 있어요.`;
    goBtn.onclick = () => switchTab("agents");
  } else if (roomKey === "meeting") {
    const latest = d.briefings?.[0];
    titleEl.textContent = "🏛️ 대회의실 · 최근 보고";
    badgeEl.textContent = `${d.briefings?.length || 0}건`;
    badgeEl.className = "badge online";
    descEl.textContent = latest ? `${latest.title} (${latest.time})` : "최근 보고를 확인해 보세요.";
    goBtn.onclick = () => switchTab("meeting");
  } else if (roomKey === "tasks") {
    const nextRun = d.upcoming_runs?.[0];
    titleEl.textContent = "💻 작업실 · 자동 실행 루틴";
    badgeEl.textContent = `${d.stats.active_schedules}개 가동`;
    badgeEl.className = "badge online";
    descEl.textContent = nextRun ? `다음 실행: ${nextRun.title} (${nextRun.time})` : "가동 중인 스케줄을 확인해 보세요.";
    goBtn.onclick = () => switchTab("tasks");
  } else if (roomKey === "memo") {
    titleEl.textContent = "☕ 라운지 · 대기 메모 & 생활행정";
    badgeEl.textContent = "대기 중";
    badgeEl.className = "badge standby";
    descEl.textContent = `뮤즈 본부장 체크리스트 ${d.system_notes?.length || 0}건과 대장님 메모를 관리할 수 있어요.`;
    goBtn.onclick = () => switchTab("memo");
  }
}

function renderAll() {
  const d = state.data;
  if (!d) return;

  document.getElementById("hq-title").textContent = d.hq_name || "승권 대장 본부";
  document.getElementById("owner-label").textContent = d.owner_label || "승권 대장님 전용";
  document.getElementById("hero-headline").textContent = `대장님, 비서 ${d.stats.agents_online}명이 가동 중이에요`;
  document.getElementById("rooms-badge").textContent = `${d.stats.rooms_active}개 방 가동`;
  document.getElementById("agents-badge").textContent = `ON ${d.stats.agents_online}/${d.stats.agents_total}명`;
  document.getElementById("sync-time").textContent = (d.updated_at || "").slice(5, 16);

  updateRoomQuickCard(state.selectedRoom);

  // Briefings
  const bList = document.getElementById("briefing-list");
  document.getElementById("briefing-count").textContent = `${d.briefings.length}건`;
  bList.innerHTML = d.briefings
    .map(
      (b) => `
      <article class="item-card">
        <div class="item-top">
          <h3 class="item-title">${b.title}</h3>
          <span class="badge online">${b.tag}</span>
        </div>
        <div class="item-meta"><span>🕒 ${b.time}</span></div>
        <p class="item-desc">${b.detail}</p>
      </article>
    `
    )
    .join("");

  // Tasks
  renderTasks();

  // Agents
  const aList = document.getElementById("agent-list");
  aList.innerHTML = d.agents
    .map(
      (a) => `
      <article class="agent-card">
        <div class="agent-head">
          <div class="agent-id">
            <div class="agent-emoji">${a.emoji}</div>
            <div>
              <p class="agent-name">${a.name}</p>
              <p class="agent-role">${a.role}</p>
            </div>
          </div>
          <span class="badge ${a.status === "online" ? "online" : "standby"}">${a.status_label}</span>
        </div>
        <div class="item-meta"><span>📍 ${a.room}</span><span>📋 담당 ${a.tasks_count}건</span></div>
        <p class="agent-highlight">${a.highlight}</p>
      </article>
    `
    )
    .join("");

  // Schedule & Calendar
  document.getElementById("cal-sync-badge").textContent =
    d.calendar_sync === "live" ? "Apple Calendar 실시간" : "Apple Calendar 동기화됨";

  document.getElementById("upcoming-list").innerHTML = d.upcoming_runs
    .map(
      (u) => `
      <div class="tl-row">
        <span class="tl-time">${u.time.slice(5)}</span>
        <span class="tl-title">${u.title}</span>
        <span class="tl-tag">${u.type}</span>
      </div>
    `
    )
    .join("");

  const combinedCal = [
    ...d.calendar_events.map((e) => ({
      time: e.start.slice(0, 10),
      title: e.title,
      tag: e.calendar,
    })),
    ...d.milestones.map((m) => ({
      time: m.date,
      title: m.title,
      tag: m.category,
    })),
  ].sort((a, b) => a.time.localeCompare(b.time));

  document.getElementById("calendar-list").innerHTML = combinedCal
    .map(
      (c) => `
      <div class="tl-row">
        <span class="tl-time">${c.time.slice(5)}</span>
        <span class="tl-title">${c.title}</span>
        <span class="tl-tag">${c.tag}</span>
      </div>
    `
    )
    .join("");

  document.getElementById("connection-list").innerHTML = d.connections
    .map(
      (c) => `
      <div class="conn-card">
        <span>${c.name}</span>
        <span class="badge online">${c.status}</span>
      </div>
    `
    )
    .join("");

  // Memos
  renderMemos();

  // Directives board
  renderDirectives();

  // Real-time reports (테무 비서 보고)
  renderReports();
}

function renderTasks() {
  const d = state.data;
  if (!d) return;
  const filtered = d.tasks.filter((t) => {
    if (state.taskFilter === "all") return true;
    return t.state === state.taskFilter;
  });
  document.getElementById("task-list").innerHTML = filtered
    .map(
      (t) => `
      <article class="item-card">
        <div class="item-top">
          <h3 class="item-title">${t.title}</h3>
          <span class="badge ${t.state === "active" ? "online" : "paused"}">${
        t.state === "active" ? "가동중" : "완료/정지"
      }</span>
        </div>
        <div class="item-meta">
          <span>⏱️ ${t.schedule}</span>
          ${t.last_run ? `<span>최근: ${t.last_run.slice(5)}</span>` : ""}
          ${t.next_run ? `<span>다음: ${t.next_run.slice(5)}</span>` : ""}
        </div>
        <p class="item-desc">${t.summary}</p>
      </article>
    `
    )
    .join("");
}

function renderMemos() {
  const uList = document.getElementById("user-memo-list");
  if (state.userMemos.length === 0) {
    uList.innerHTML = `<div class="memo-item"><span>아직 등록된 메모가 없어요. 위 입력창에 남겨보세요.</span></div>`;
  } else {
    uList.innerHTML = state.userMemos
      .map(
        (m, idx) => `
        <div class="memo-item ${m.done ? "done" : ""}">
          <label class="memo-left">
            <input type="checkbox" ${m.done ? "checked" : ""} data-idx="${idx}" class="memo-chk" />
            <span>${m.text}</span>
          </label>
          <button class="memo-del" data-idx="${idx}" title="삭제">✕</button>
        </div>
      `
      )
      .join("");
  }

  const sList = document.getElementById("system-memo-list");
  sList.innerHTML = (state.data?.system_notes || [])
    .map(
      (n) => `
      <div class="memo-item">
        <span>${n.text}</span>
        <span class="tl-tag">${n.tag}</span>
      </div>
    `
    )
    .join("");
}

async function loadStatus() {
  const liveText = document.getElementById("live-text");
  liveText.textContent = "동기화 중...";
  try {
    const res = await fetch(`data/status.json?t=${Date.now()}`);
    state.data = await res.json();
    renderAll();
    detectNewItems();
    liveText.textContent = "실시간 연결";
  } catch (err) {
    liveText.textContent = "연결 확인 필요";
  }
}

function startAutoRefresh() {
  if (autoRefreshTimer) return;
  autoRefreshTimer = setInterval(() => {
    loadStatus();
  }, 60000); // 60초마다 data/status.json 다시 불러오기
}

document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => switchTab(btn.dataset.tab));
});

document.querySelectorAll(".map-pin").forEach((pin) => {
  pin.addEventListener("click", () => updateRoomQuickCard(pin.dataset.room));
});

document.getElementById("style-basic").addEventListener("click", () => {
  state.styleMode = "basic";
  document.getElementById("style-basic").classList.add("active");
  document.getElementById("style-clay").classList.remove("active");
  document.getElementById("office-img").src = "assets/office-basic.png";
});

document.getElementById("style-clay").addEventListener("click", () => {
  state.styleMode = "clay";
  document.getElementById("style-clay").classList.add("active");
  document.getElementById("style-basic").classList.remove("active");
  document.getElementById("office-img").src = "assets/office-clay.png";
});

document.getElementById("motion-toggle").addEventListener("click", (e) => {
  state.motion = !state.motion;
  e.currentTarget.classList.toggle("active", state.motion);
  e.currentTarget.textContent = state.motion ? "✨ 움직임 ON" : "✨ 움직임 OFF";
  document.getElementById("office-stage").classList.toggle("motion-on", state.motion);
});

document.querySelectorAll(".filter-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.taskFilter = btn.dataset.filter;
    document.querySelectorAll(".filter-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    renderTasks();
  });
});

document.getElementById("memo-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const input = document.getElementById("memo-input");
  const text = input.value.trim();
  if (!text) return;
  state.userMemos.unshift({ text, done: false });
  localStorage.setItem("seungkwon_hq_memos", JSON.stringify(state.userMemos));
  input.value = "";
  renderMemos();
});

document.getElementById("user-memo-list").addEventListener("click", (e) => {
  if (e.target.classList.contains("memo-chk")) {
    const idx = Number(e.target.dataset.idx);
    state.userMemos[idx].done = !state.userMemos[idx].done;
    localStorage.setItem("seungkwon_hq_memos", JSON.stringify(state.userMemos));
    renderMemos();
  } else if (e.target.classList.contains("memo-del")) {
    const idx = Number(e.target.dataset.idx);
    state.userMemos.splice(idx, 1);
    localStorage.setItem("seungkwon_hq_memos", JSON.stringify(state.userMemos));
    renderMemos();
  }
});

document.getElementById("refresh-btn").addEventListener("click", loadStatus);

// 알림 켜기/끄기 (Notification API 권한 요청)
document.getElementById("notify-toggle").addEventListener("click", async () => {
  if (!("Notification" in window)) {
    updateNotifyUI();
    return;
  }
  if (Notification.permission === "denied") {
    updateNotifyUI();
    return;
  }
  if (Notification.permission === "granted") {
    state.notifyOn = !state.notifyOn;
    if (state.notifyOn) {
      localStorage.setItem("seungkwon_hq_notify", "on");
    } else {
      localStorage.removeItem("seungkwon_hq_notify");
    }
    updateNotifyUI();
    return;
  }
  const result = await Notification.requestPermission();
  if (result === "granted") {
    state.notifyOn = true;
    localStorage.setItem("seungkwon_hq_notify", "on");
  }
  updateNotifyUI();
});

// Directives board: 필터
document.querySelectorAll(".dfilter-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.directiveFilter = btn.dataset.directiveFilter;
    document.querySelectorAll(".dfilter-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    renderDirectives();
  });
});

// Directives board: 지시 등록 (localStorage 저장)
document.getElementById("directive-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const title = document.getElementById("directive-title").value.trim();
  if (!title) return;
  const owner = document.getElementById("directive-owner").value;
  const progress = Math.max(0, Math.min(100, Number(document.getElementById("directive-progress").value) || 0));
  const status = progress >= 100 ? "완료" : progress <= 0 ? "대기" : "진행중";
  const newDirective = {
    id: `local-${Date.now()}`,
    title,
    from: "승권 대장님",
    owner,
    status,
    progress,
    updated_at: formatDirectiveTime(new Date()),
    detail: "직접 등록한 지시",
  };
  state.localDirectives.unshift(newDirective);
  state.seenIds.add(newDirective.id); // 직접 등록한 지시는 알림 대상에서 제외
  saveSeenIds();
  saveLocalDirectives();
  document.getElementById("directive-title").value = "";
  document.getElementById("directive-progress").value = "0";
  renderDirectives();
});

// Real-time reports: 보고 등록 (localStorage 저장)
document.getElementById("report-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const title = document.getElementById("report-title").value.trim();
  const detail = document.getElementById("report-detail").value.trim();
  if (!title || !detail) return;
  const level = document.getElementById("report-level").value;
  const newReport = {
    id: `local-rep-${Date.now()}`,
    time: formatDirectiveTime(new Date()),
    agent: "테무 비서",
    title,
    detail,
    level,
  };
  state.localReports.unshift(newReport);
  state.seenIds.add(newReport.id); // 직접 등록한 보고는 알림 대상에서 제외
  saveSeenIds();
  saveLocalReports();
  document.getElementById("report-title").value = "";
  document.getElementById("report-detail").value = "";
  renderReports();
});

// Directives board: JSON 내보내기 (지시 + 보고 함께)
function exportBoardJSON() {
  return JSON.stringify(
    {
      directives: mergedDirectives(),
      reports: mergedReports(),
    },
    null,
    2
  );
}

document.getElementById("directive-export-copy").addEventListener("click", async () => {
  const msg = document.getElementById("directive-export-msg");
  const text = exportBoardJSON();
  try {
    await navigator.clipboard.writeText(text);
    msg.textContent = "✅ 클립보드에 복사했어요. data/status.json의 directives·reports 배열에 붙여넣고 GitHub에 올리면 다른 기기에도 반영돼요.";
  } catch (err) {
    msg.textContent = "⚠️ 복사에 실패했어요. 아래 파일 다운로드를 이용해 주세요.";
  }
});

document.getElementById("directive-export-download").addEventListener("click", () => {
  const msg = document.getElementById("directive-export-msg");
  const blob = new Blob([exportBoardJSON()], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "hq-board.json";
  a.click();
  URL.revokeObjectURL(url);
  msg.textContent = "✅ hq-board.json을 받았어요. data/status.json의 directives·reports 배열에 붙여넣고 GitHub에 올리면 다른 기기에도 반영돼요.";
});

loadStatus();
startAutoRefresh();
updateNotifyUI();
