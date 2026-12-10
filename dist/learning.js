(function () {
  "use strict";
  const KEY = "my-timetable-learning-v1";
  const TAB = "Learning Log";
  const RANGE = encodeURIComponent("'Learning Log'!A:B");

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

  function mount({ courses, schedule, today, requestSync }) {
    let cache = { rows: [], pending: [] };
    try {
      const saved = JSON.parse(localStorage.getItem(KEY));
      if (Array.isArray(saved?.rows) && Array.isArray(saved?.pending)) cache = saved;
    } catch { /* Start with an empty cache. */ }
    let syncState = "local";
    let courseFilter = "all";
    let query = "";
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
        option("", "收件箱"),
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
    const library = dialog("学习资料");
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
    library.append(filters, list);
    toolbar.append(
      button("＋ 快速记", () => edit("note", "")),
      button("科目与收件箱", () => { library.showModal(); render(); }),
      live,
    );
    (schedule.closest(".schedule-wrap") || schedule).before(toolbar);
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
      if (!library.open) return;
      const all = records();
      const byId = new Map(all.map((record) => [record.id, record]));
      const matches = all.filter((record) => {
        if (courseFilter !== "all" && record.course !== courseFilter) return false;
        return [record.text, record.title, record.week, record.reference,
          record.course, label(record.course), byId.get(record.resourceId)?.title]
          .some((value) => String(value || "").toLowerCase().includes(query));
      });
      list.replaceChildren();
      for (const [kind, title] of [["note", "课堂重点"], ["resource", "Slides 与 Tutorials"]]) {
        list.append(el("h3", title));
        const items = matches.filter((record) => record.kind === kind).reverse();
        if (!items.length) list.append(el("p", query ? "没有符合搜索的记录。" : "这里还没有记录。"));
        for (const record of items) {
          const item = el("article");
          item.append(el("strong", record.text || record.title),
            el("p", [label(record.course), record.date, record.type, record.week, record.reference].filter(Boolean).join(" · ")));
          const resource = kind === "resource" ? record : byId.get(record.resourceId);
          const href = safeLink(resource?.url);
          if (href) {
            const link = el("a", resource.title);
            link.href = href;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            item.append(link);
          }
          item.append(button("编辑", () => edit(kind, record.course, record.date, record)));
          list.append(item);
        }
      }
    }

    function edit(kind, course, date = today(), existing = {}) {
      const note = kind === "note";
      const node = dialog(existing.id ? "编辑学习记录" : note ? "记课堂重点" : "添加科目资料");
      const form = el("form");
      const fields = {};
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
        const url = field("url", "资料链接", "input", true);
        url.type = "url";
        url.value = existing.url || "";
        url.oninput = () => url.setCustomValidity("");
        field("week", "周次").value = existing.week || "";
      }
      const save = el("button", "保存");
      save.className = "tool-btn add";
      const error = el("p");
      error.setAttribute("role", "alert");
      form.append(save, error);
      form.onsubmit = (event) => {
        event.preventDefault();
        if (!primary.value.trim()) { primary.focus(); return; }
        if (!note && !safeLink(fields.url.value)) {
          fields.url.setCustomValidity("请输入 http 或 https 链接。");
          fields.url.reportValidity();
          return;
        }
        const record = { id: existing.id || crypto.randomUUID(), kind };
        for (const [name, input] of Object.entries(fields)) record[name] = input.value.trim();
        const row = [crypto.randomUUID(), JSON.stringify(record)];
        cache.pending.push(row);
        try { persist(); } catch {
          cache.pending.pop();
          error.textContent = "无法保存到此设备，请保留窗口并检查浏览器存储。";
          return;
        }
        node.close();
        render();
        requestSync();
      };
      node.append(form);
      node.addEventListener("close", () => node.remove(), { once: true });
      node.showModal();
      primary.focus();
    }

    live.textContent = statusText();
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
