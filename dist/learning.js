(function () {
  "use strict";
  const KEY = "my-timetable-learning-v1";
  const TAB = "Learning Log";
  const RANGE = encodeURIComponent("'Learning Log'!A:B");
  const fileTypes = {
    pdf: "application/pdf",
    ppt: "application/vnd.ms-powerpoint",
    pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  };

  function reduce(rows) {
    const revisions = new Set();
    const records = new Map();
    for (const [revision, payload] of rows) {
      if (!revision || revisions.has(revision)) continue;
      try {
        const record = JSON.parse(payload);
        if (!record?.id || !["note", "resource"].includes(record.kind)) continue;
        revisions.add(revision);
        records.set(record.id, record);
      } catch { /* Ignore malformed rows. */ }
    }
    return [...records.values()];
  }

  function mount({ courses, schedule, today, requestSync, uploadFile }) {
    let cache = { rows: [], pending: [] };
    try {
      const saved = JSON.parse(localStorage.getItem(KEY));
      if (Array.isArray(saved?.rows) && Array.isArray(saved?.pending)) cache = saved;
    } catch { /* Start with an empty cache. */ }
    let syncState = "local";
    let courseFilter = "all";
    let query = "";
    let view = "resources";
    const app = schedule.closest("main");
    const records = () => reduce([...cache.rows, ...cache.pending]);
    const persist = () => localStorage.setItem(KEY, JSON.stringify(cache));
    const label = (course) => courses[course]?.name || "收件箱";

    function el(tag, value) {
      const node = document.createElement(tag);
      if (value) node.textContent = value;
      return node;
    }
    function button(title, action) {
      const node = el("button", title);
      node.type = "button";
      node.className = "tool-btn";
      node.onclick = action;
      return node;
    }
    function dialog(title) {
      const node = el("dialog");
      node.className = "learning-dialog";
      const head = el("header");
      head.append(el("h2", title), button("关闭", () => node.close()));
      node.append(head);
      document.body.append(node);
      return node;
    }
    function option(value, title) {
      return new Option(title, value);
    }
    function courseOptions(select, all = false) {
      select.replaceChildren(
        ...(all ? [option("all", "全部科目")] : []),
        ...(!all ? [option("", "收件箱")] : []),
        ...Object.entries(courses).map(([id, course]) =>
          option(id, `${course.fullCode} · ${course.name}`)),
      );
    }
    function statusText() {
      if (cache.pending.length) {
        const suffix = syncState === "error" ? " · 同步失败，可重试" : "";
        return `待同步 ${cache.pending.length} 条${suffix}`;
      }
      if (syncState === "synced") return "学习记录已同步";
      if (syncState === "error") return "同步失败，请重试";
      if (syncState === "syncing") return "正在同步…";
      return "连接 Google 后可跨设备同步";
    }

    const toolbar = el("nav");
    toolbar.className = "learning-toolbar";
    toolbar.setAttribute("aria-label", "学习记录");
    const live = el("span");
    live.setAttribute("role", "status");
    const library = el("section");
    library.className = "learning-library";
    library.append(el("h1", "学习资料"));
    const tabs = el("nav");
    tabs.className = "learning-tabs";
    tabs.setAttribute("aria-label", "学习资料分类");
    const tabButtons = new Map();
    for (const [id, title] of [["resources", "资料"], ["notes", "课堂重点"], ["inbox", "收件箱"]]) {
      const tab = button(title, () => { view = id; render(); });
      tabButtons.set(id, tab);
      tabs.append(tab);
    }
    const filters = el("div");
    filters.className = "learning-filters";
    const subject = el("select");
    subject.setAttribute("aria-label", "科目");
    courseOptions(subject, true);
    const search = el("input");
    search.type = "search";
    search.placeholder = "搜笔记、科目或资料";
    search.setAttribute("aria-label", search.placeholder);
    const list = el("div");
    list.className = "learning-list";
    filters.append(subject, search,
      button("＋ 记重点", () => edit("note", courseFilter === "all" ? "" : courseFilter)),
      button("＋ 加资料", () => edit("resource", courses[courseFilter] ? courseFilter : Object.keys(courses)[0])));
    library.append(tabs, filters, list);
    const timetableLink = el("a", "时间表");
    timetableLink.href = "#timetable";
    const libraryLink = el("a", "学习资料");
    libraryLink.href = "#learning";
    toolbar.append(
      timetableLink, libraryLink,
      button("＋ 快速记", () => edit("note", "")),
      button("Google 同步", () => document.getElementById("syncButton").click()),
      live,
    );
    app.prepend(toolbar);
    app.append(library);
    function showPage() {
      const isLearning = location.hash === "#learning";
      app.dataset.page = isLearning ? "learning" : "timetable";
      library.hidden = !isLearning;
      timetableLink.setAttribute("aria-current", isLearning ? "false" : "page");
      libraryLink.setAttribute("aria-current", isLearning ? "page" : "false");
      render();
    }
    window.addEventListener("hashchange", showPage);
    subject.onchange = () => { courseFilter = subject.value; render(); };
    search.oninput = () => { query = search.value.trim().toLowerCase(); render(); };

    function safeLink(value) {
      try {
        const url = new URL(value);
        return ["https:", "http:"].includes(url.protocol) ? url.href : "";
      } catch { return ""; }
    }
    function render() {
      live.textContent = statusText();
      if (library.hidden) return;
      for (const [id, tab] of tabButtons) tab.setAttribute("aria-pressed", String(view === id));
      subject.disabled = view === "inbox";
      const all = records();
      const byId = new Map(all.map((record) => [record.id, record]));
      const matches = all.filter((record) => {
        if (view === "inbox") {
          if (record.kind !== "note" || record.course) return false;
        } else {
          const kind = view === "resources" ? "resource" : "note";
          if (record.kind !== kind || !record.course) return false;
          if (courseFilter !== "all" && record.course !== courseFilter) return false;
        }
        return [record.text, record.title, record.week, record.reference,
          record.course, label(record.course), byId.get(record.resourceId)?.title]
          .some((value) => String(value || "").toLowerCase().includes(query));
      });
      list.replaceChildren();
      if (!matches.length) list.append(el("p", query ? "没有符合搜索的记录。" : "这里还没有记录。"));
      const groups = new Map();
      for (const record of matches) {
        const key = view === "resources" ? `${label(record.course)} · ${record.week || "未标周次"}` : label(record.course);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(record);
      }
      for (const [title, items] of [...groups].sort(([a], [b]) => a.localeCompare(b, "zh", { numeric: true }))) {
        list.append(el("h3", title));
        for (const record of items.reverse()) {
          const item = el("article");
          const details = el("div");
          details.append(el("strong", record.text || record.title),
            el("p", [record.date, record.type, record.fileType, record.reference].filter(Boolean).join(" · ")));
          item.append(details);
          const resource = record.kind === "resource" ? record : byId.get(record.resourceId);
          const href = safeLink(resource?.url);
          if (href) {
            const link = el("a", record.kind === "resource" ? "打开" : resource.title);
            link.setAttribute("aria-label", `打开 ${resource.title}`);
            link.href = href;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            item.append(link);
          }
          item.append(button("编辑", () => edit(record.kind, record.course, record.date, record)));
          list.append(item);
        }
      }
    }

    function edit(kind, course, date = today(), existing = {}) {
      const note = kind === "note";
      const node = dialog(existing.id ? "编辑学习记录" : note ? "记课堂重点" : "添加科目资料");
      const form = el("form");
      const fields = {};
      let fileInput;
      let uploaded;
      function field(name, title, tag = "input", required = false) {
        const wrapper = el("label", title);
        const input = el(tag);
        input.required = required;
        wrapper.append(input);
        form.append(wrapper);
        fields[name] = input;
        return input;
      }
      const primary = field(note ? "text" : "title", note ? "重点" : "资料名称", note ? "textarea" : "input", true);
      primary.value = existing.text || existing.title || "";
      primary.placeholder = note ? "例如：老师说 Tutorial 4 Q3 会考" : "例如：Week 5 Slides";
      const select = field("course", "科目", "select", !note);
      courseOptions(select);
      if (!note) select.remove(0);
      select.value = course;
      if (note) {
        const input = field("date", "上课日期", "input", true);
        input.type = "date";
        input.value = date;
        const more = el("details");
        more.append(el("summary", "补充周次、页码或关联资料"));
        form.append(more);
        const reference = field("reference", "页码或题号");
        reference.value = existing.reference || "";
        more.append(reference.parentElement);
        const resource = field("resourceId", "关联资料", "select");
        more.append(resource.parentElement);
        function updateResources(selected) {
          resource.replaceChildren(option("", "请选择"),
            ...records().filter((item) => item.kind === "resource" && item.course === select.value)
              .map((item) => option(item.id, item.title)));
          resource.value = selected || "";
        }
        updateResources(existing.resourceId);
        select.onchange = () => updateResources("");
        field("week", "周次").value = existing.week || "";
        more.append(fields.week.parentElement);
        more.open = Boolean(existing.reference || existing.resourceId || existing.week);
      } else {
        const type = field("type", "类别", "select");
        type.append(option("Slides", "Slides"), option("Tutorial", "Tutorial"), option("其他", "其他"));
        type.value = existing.type || "Slides";
        const url = field("url", "资料链接");
        url.type = "url";
        url.value = existing.url || "";
        url.oninput = () => url.setCustomValidity("");
        const fileLabel = el("label", "或选择文件上传（PDF、PPT、PPTX）");
        fileInput = el("input");
        fileInput.type = "file";
        fileInput.accept = ".pdf,.ppt,.pptx";
        fileInput.onchange = () => {
          uploaded = null;
          url.setCustomValidity("");
          const file = fileInput.files[0];
          if (file && !primary.value.trim()) primary.value = file.name.replace(/\.[^.]+$/, "");
        };
        fileLabel.append(fileInput);
        form.append(fileLabel);
        form.append(button("连接 Google Drive", () => document.getElementById("syncButton").click()));
        field("week", "周次").value = existing.week || "";
      }
      const save = el("button", "保存");
      save.className = "tool-btn add";
      const error = el("p");
      error.setAttribute("role", "alert");
      form.append(save, error);
      form.onsubmit = async (event) => {
        event.preventDefault();
        if (save.disabled) return;
        if (!primary.value.trim()) { primary.focus(); return; }
        const file = fileInput?.files[0];
        if (!note && !file && !safeLink(fields.url.value)) {
          fields.url.setCustomValidity("请输入 http 或 https 链接。");
          fields.url.reportValidity();
          return;
        }
        const record = { id: existing.id || crypto.randomUUID(), kind };
        for (const [name, input] of Object.entries(fields)) record[name] = input.value.trim();
        if (!note && existing.fileType && existing.url === record.url) record.fileType = existing.fileType;
        if (file) {
          const extension = file.name.split(".").pop().toLowerCase();
          if (!Object.hasOwn(fileTypes, extension) || !file.size) {
            error.textContent = "请选择非空的 PDF、PPT 或 PPTX 文件。";
            return;
          }
          save.disabled = true;
          fileInput.disabled = true;
          const closeButton = node.querySelector("header button");
          closeButton.disabled = true;
          save.textContent = "正在上传…";
          error.textContent = "";
          try {
            uploaded ||= await uploadFile(file, fileTypes[extension]);
            if (!uploaded.id) throw new Error("Google Drive 尚未确认上传。");
            record.url = safeLink(uploaded.webViewLink) || `https://drive.google.com/file/d/${encodeURIComponent(uploaded.id)}/view`;
            record.fileType = extension.toUpperCase();
          } catch (failure) {
            error.textContent = failure.message === "AUTH_REQUIRED"
              ? "请先连接 Google，再重新上传。"
              : "上传失败，请检查网络或 Google Drive 权限后重试。";
            return;
          } finally {
            save.disabled = false;
            fileInput.disabled = false;
            closeButton.disabled = false;
            save.textContent = "保存";
          }
        }
        const row = [crypto.randomUUID(), JSON.stringify(record)];
        cache.pending.push(row);
        try { persist(); } catch {
          cache.pending.pop();
          error.textContent = "无法保存到此设备，请保留窗口并检查浏览器存储。";
          return;
        }
        node.close();
        if (!library.hidden) {
          view = !note ? "resources" : record.course ? "notes" : "inbox";
          if (record.course && courseFilter !== "all") {
            courseFilter = record.course;
            subject.value = courseFilter;
          }
        }
        render();
        requestSync();
      };
      node.append(form);
      node.addEventListener("cancel", (event) => { if (save.disabled) event.preventDefault(); });
      node.addEventListener("close", () => node.remove(), { once: true });
      node.showModal();
      primary.focus();
    }

    showPage();
    return {
      attachToClass(detail, course, date) {
        detail.querySelector(".learning-class-action")?.remove();
        const action = button("＋ 记这堂课的重点", () => {
          detail.close();
          edit("note", course, date);
        });
        action.classList.add("learning-class-action");
        detail.append(action);
      },
      status(status) {
        syncState = status.state;
        live.textContent = statusText();
        if (status.state === "synced" && cache.pending.length) queueMicrotask(requestSync);
      },
      async sync({ api, sheetId }) {
        const base = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}`;
        const metadata = () => api(`${base}?fields=sheets.properties.title`);
        const hasTab = (book) => book.sheets?.some(({ properties }) => properties.title === TAB);
        if (!hasTab(await metadata())) {
          try {
            await api(`${base}:batchUpdate`, {
              method: "POST",
              body: JSON.stringify({ requests: [{ addSheet: { properties: { title: TAB } } }] }),
            });
          } catch (error) {
            if (!hasTab(await metadata())) throw error;
          }
        }
        const endpoint = `${base}/values/${RANGE}`;
        const read = async () => (await api(endpoint)).values || [];
        let rows = await read();
        const pending = [...cache.pending];
        const existing = new Set(rows.map(([id]) => id));
        const missing = pending.filter(([id]) => !existing.has(id));
        if (missing.length) {
          await api(`${endpoint}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, {
            method: "POST", body: JSON.stringify({ values: missing }),
          });
          rows = await read();
        }
        const confirmed = new Set(rows.map(([id]) => id));
        if (pending.some(([id]) => !confirmed.has(id))) {
          throw new Error("学习记录尚未确认写入，请重试同步。");
        }
        cache.rows = rows;
        cache.pending = cache.pending.filter(([id]) => !confirmed.has(id));
        persist();
        render();
      },
    };
  }
  window.GoogleLearning = { mount, reduce };
})();
