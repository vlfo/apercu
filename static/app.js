(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);

  const MIN_SOURCE_LENGTH = 40;
  const MAX_SOURCE_LENGTH = 50000;
  const MAX_FILE_BYTES = 15 * 1024 * 1024;
  const ALLOWED_EXTENSIONS = new Set(["pdf", "docx", "txt", "md"]);
  const REQUEST_ABORT_MS = 260000;
  const SLOW_NOTICE_MS = 20000;
  const OPTION_LETTERS = ["A", "B", "C", "D", "E", "F"];

  const LEVEL_LABELS = {
    "Beginner-friendly": "Plain language",
    Intermediate: "Intermediate",
    Advanced: "Advanced"
  };

  const LANGUAGE_CODES = {
    English: "en",
    Finnish: "fi",
    Swedish: "sv",
    Spanish: "es",
    German: "de"
  };

  const TABS = [
    ["overview", "Overview"],
    ["mnemonics", "Mnemonics"],
    ["explanations", "Explanations"],
    ["flashcards", "Flashcards"],
    ["quiz", "Quiz"]
  ];

  const TOO_SLOW_MESSAGE = "The AI service took too long to answer. Your notes are still here, so try again.";
  const READER_LOAD_PREFIX = "The file reader could not load.";

  const sourceInput = $("source");
  const fileInput = $("file");
  const drop = $("drop");
  const fileError = $("file-error");
  const form = $("build-form");
  const buildButton = $("build");
  const guideView = $("guide-view");
  const notice = $("notice");

  let selectedFile = null;
  let kit = null;
  let guideLevel = "";
  let guideLanguage = "";
  let guideLangCode = "en";
  let activeTab = "overview";
  let quizState = {};
  let generating = false;
  let slowTimer = null;
  let abortTimer = null;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  /* Safe Markdown: escape all text first, then add a small set of tags */

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function renderInline(raw) {
    const codes = [];
    let text = escapeHtml(String(raw === undefined || raw === null ? "" : raw).replace(/\u0000/g, "")).replace(/`([^`]+)`/g, (match, code) => {
      codes.push(code);
      return "\u0000" + (codes.length - 1) + "\u0000";
    });

    text = text.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    text = text.replace(/__([^_]+)__/g, "<strong>$1</strong>");
    text = text.replace(/(^|[\s(])\*([^*\n]+)\*/g, "$1<em>$2</em>");
    text = text.replace(/(^|[\s(])_([^_\n]+)_/g, "$1<em>$2</em>");
    text = text.replace(/\u0000(\d+)\u0000/g, (match, index) => "<code>" + codes[Number(index)] + "</code>");

    return text;
  }

  function markdownHtml(source) {
    const lines = String(source || "").replace(/\r\n?/g, "\n").split("\n");
    const out = [];
    let index = 0;

    const itemPattern = /^\s*(?:([-*+])|(\d+)[.)])\s+(.*)$/;

    function isBlockStart(line) {
      return (
        /^#{1,4}\s+/.test(line) ||
        /^\s*(?:[-*+]|\d+[.)])\s+/.test(line) ||
        /^>\s?/.test(line) ||
        /^```/.test(line) ||
        /^(?:---+|\*\*\*+)\s*$/.test(line)
      );
    }

    while (index < lines.length) {
      const line = lines[index];

      if (!line.trim()) {
        index += 1;
        continue;
      }

      if (/^```/.test(line)) {
        const code = [];
        index += 1;
        while (index < lines.length && !/^```\s*$/.test(lines[index])) {
          code.push(lines[index]);
          index += 1;
        }
        index += 1;
        out.push("<pre><code>" + escapeHtml(code.join("\n")) + "</code></pre>");
        continue;
      }

      const heading = line.match(/^(#{1,4})\s+(.*)$/);
      if (heading) {
        const tag = heading[1].length <= 2 ? "h4" : "h5";
        out.push("<" + tag + ">" + renderInline(heading[2]) + "</" + tag + ">");
        index += 1;
        continue;
      }

      if (/^\s*(?:---+|\*\*\*+)\s*$/.test(line)) {
        out.push("<hr>");
        index += 1;
        continue;
      }

      if (/^>\s?/.test(line)) {
        const body = [];
        while (index < lines.length && /^>\s?/.test(lines[index])) {
          body.push(lines[index].replace(/^>\s?/, ""));
          index += 1;
        }
        out.push("<blockquote><p>" + renderInline(body.join(" ")) + "</p></blockquote>");
        continue;
      }

      const item = line.match(itemPattern);
      if (item) {
        const ordered = Boolean(item[2]);
        const items = [];

        while (index < lines.length) {
          const next = lines[index].match(itemPattern);
          if (!next || Boolean(next[2]) !== ordered) break;
          items.push(next[3]);
          index += 1;
        }

        const tag = ordered ? "ol" : "ul";
        out.push(
          "<" + tag + ">" +
          items.map((entry) => "<li>" + renderInline(entry) + "</li>").join("") +
          "</" + tag + ">"
        );
        continue;
      }

      const para = [line];
      index += 1;

      while (index < lines.length && lines[index].trim() && !isBlockStart(lines[index])) {
        para.push(lines[index]);
        index += 1;
      }

      out.push("<p>" + renderInline(para.join(" ")) + "</p>");
    }

    return out.join("");
  }

  function markdownBlock(tag, className, source) {
    const node = el(tag, ("md " + (className || "")).trim());
    node.innerHTML = markdownHtml(source);
    return node;
  }

  function inlineNode(tag, className, source) {
    const node = el(tag, className);
    node.innerHTML = renderInline(source || "");
    return node;
  }

  function extraSections() {
    return Array.isArray(kit && kit.sections) ? kit.sections : [];
  }

  function guideTabs() {
    const tabs = TABS.slice();

    extraSections().forEach((section, index) => {
      tabs.push(["section-" + index, section.title || "Extra " + (index + 1)]);
    });

    return tabs;
  }

  function showNotice(message) {
    notice.textContent = message;
    notice.hidden = false;
    notice.classList.remove("notice-enter");
    void notice.offsetWidth;
    notice.classList.add("notice-enter");
  }

  function clearNotice() {
    notice.textContent = "";
    notice.hidden = true;
  }

  /* Files */

  function extensionOf(name) {
    const parts = String(name || "").toLowerCase().split(".");
    return parts.length > 1 ? parts.pop() : "";
  }

  function showFileError(message) {
    fileError.textContent = message;
    fileError.hidden = false;
  }

  function clearFileError() {
    fileError.textContent = "";
    fileError.hidden = true;
  }

  function formatSize(bytes) {
    if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + " KB";
    return (bytes / 1024 / 1024).toFixed(1) + " MB";
  }

  function updateFileView() {
    const hasFile = Boolean(selectedFile);
    // A guide is built from one source at a time. Hide the notes field while
    // a file is attached so it is clear what gets sent.
    $("notes-field").hidden = hasFile;
    $("drop-empty").hidden = hasFile;
    $("drop-file").hidden = !hasFile;
    if (hasFile) {
      $("file-name").textContent = selectedFile.name;
      $("file-size").textContent = formatSize(selectedFile.size);
    }
  }

  function clearFile() {
    selectedFile = null;
    fileInput.value = "";
    updateFileView();
  }

  function setFile(file) {
    if (!file) return;
    clearFileError();

    if (!ALLOWED_EXTENSIONS.has(extensionOf(file.name))) {
      clearFile();
      showFileError("That file type is not supported. Use a PDF, DOCX, TXT or MD file.");
      return;
    }

    if (file.size > MAX_FILE_BYTES) {
      clearFile();
      showFileError("That file is over 15 MB. Choose a smaller file.");
      return;
    }

    selectedFile = file;
    updateFileView();
    $("remove").focus();
  }

  $("choose").addEventListener("click", () => fileInput.click());

  $("remove").addEventListener("click", () => {
    clearFile();
    clearFileError();
    $("choose").focus();
  });

  fileInput.addEventListener("change", () => setFile(fileInput.files[0]));

  sourceInput.addEventListener("input", () => {
    if (selectedFile) clearFile();
    clearFileError();
  });

  ["dragenter", "dragover"].forEach((type) => {
    drop.addEventListener(type, (event) => {
      event.preventDefault();
      drop.classList.add("drag");
    });
  });

  ["dragleave", "drop"].forEach((type) => {
    drop.addEventListener(type, (event) => {
      event.preventDefault();
      drop.classList.remove("drag");
    });
  });

  drop.addEventListener("drop", (event) => {
    const file = event.dataTransfer && event.dataTransfer.files[0];
    if (file) setFile(file);
  });

  ["dragover", "drop"].forEach((type) => {
    window.addEventListener(type, (event) => event.preventDefault());
  });

  /* Document readers, loaded only when a file needs them */

  const scriptLoads = {};

  function loadScript(src) {
    if (!scriptLoads[src]) {
      scriptLoads[src] = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = src;
        script.async = true;
        script.onload = () => resolve();
        script.onerror = () => {
          delete scriptLoads[src];
          reject(new Error(READER_LOAD_PREFIX + " Check your internet connection and try again."));
        };
        document.head.append(script);
      });
    }
    return scriptLoads[src];
  }

  async function getPdfReader() {
    if (!window.pdfjsLib) {
      await loadScript("/static/vendor/pdf.min.js");
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = "/static/vendor/pdf.worker.min.js";
    }
    return window.pdfjsLib;
  }

  async function getDocxReader() {
    if (!window.mammoth) {
      await loadScript("/static/vendor/mammoth.browser.min.js");
    }
    return window.mammoth;
  }

  async function readPdf(file) {
    const pdfjs = await getPdfReader();
    const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    const pages = [];

    for (let number = 1; number <= pdf.numPages; number += 1) {
      const page = await pdf.getPage(number);
      const content = await page.getTextContent();
      const text = content.items
        .map((item) => item.str || "")
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      if (text) pages.push(text);
    }

    return pages.join("\n\n");
  }

  async function extractText(file) {
    const extension = extensionOf(file.name);

    if (extension === "txt" || extension === "md") {
      return file.text();
    }

    if (extension === "docx") {
      const mammoth = await getDocxReader();
      const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
      return result.value || "";
    }

    if (extension === "pdf") {
      return readPdf(file);
    }

    throw new Error("That file type is not supported. Use a PDF, DOCX, TXT or MD file.");
  }

  /* States */

  function renderEmpty() {
    guideView.replaceChildren();
    const wrap = el("div", "empty");
    wrap.append(
      el("h2", "", "Your study guide will appear here"),
      el("p", "", "You get an overview, mnemonics, explanations, flashcards, a quiz of 10 or more questions, and extra sections written for your material.")
    );
    guideView.append(wrap);
  }

  function skeletonRow(dotClass, lineClass) {
    const row = el("div", "sk-row");
    row.append(el("span", "sk " + dotClass), el("div", "sk sk-line " + lineClass));
    return row;
  }

  function renderLoading(caption) {
    guideView.replaceChildren();

    const wrap = el("div", "skeleton");
    wrap.setAttribute("role", "status");
    wrap.setAttribute("aria-live", "polite");

    const title = el("div", "sk sk-title");
    title.setAttribute("aria-hidden", "true");
    const meta = el("div", "sk sk-meta");
    meta.setAttribute("aria-hidden", "true");

    const tabs = el("div", "sk-tabs");
    tabs.setAttribute("aria-hidden", "true");
    for (let index = 0; index < 7; index += 1) tabs.append(el("span", "sk"));

    const body = el("div", "sk-body");
    body.setAttribute("aria-hidden", "true");
    ["w-100", "w-94", "w-64"].forEach((width) => {
      body.append(el("div", "sk sk-line " + width));
    });
    body.append(el("div", "sk sk-sub"));
    ["w-96", "w-88", "w-96", "w-72"].forEach((width) => {
      body.append(skeletonRow("sk-dot", width));
    });

    const box = el("div", "sk-box");
    box.setAttribute("aria-hidden", "true");
    box.append(el("div", "sk sk-sub"));
    ["w-88", "w-96", "w-64"].forEach((width) => {
      box.append(skeletonRow("sk-dot", width));
    });
    body.append(box);

    const text = el(
      "p",
      "loading-text",
      caption || "Building your study guide. This can take a minute or two."
    );
    text.id = "loading-text";

    wrap.append(title, meta, tabs, body, text);
    guideView.append(wrap);
  }

  /* Guide */

  function renderGuide() {
    guideView.replaceChildren();

    const head = el("div", "guide-head");
    head.lang = guideLangCode;

    const headTop = el("div", "guide-top");
    const titleWrap = el("div", "guide-title");
    titleWrap.append(el("h2", "", kit.title || "Your study guide"));

    const meta = [guideLevel, guideLanguage].filter(Boolean).join(", ");

    if (meta) {
      titleWrap.append(el("p", "guide-meta", meta));
    }

    const actions = el("div", "guide-actions");
    const download = el("button", "btn quiet small", "Download .md");
    download.type = "button";
    download.addEventListener("click", downloadMarkdown);
    actions.append(download);
    headTop.append(titleWrap, actions);
    head.append(headTop);

    const tablist = el("div", "tabs");
    tablist.setAttribute("role", "tablist");
    tablist.setAttribute("aria-label", "Study guide sections");

    const tabs = guideTabs();

    tabs.forEach(([id, label]) => {
      const tab = el("button", "tab", label);
      tab.type = "button";
      tab.id = "tab-" + id;
      tab.dataset.tab = id;
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-controls", "panel");
      tab.setAttribute("aria-selected", String(id === activeTab));
      tab.tabIndex = id === activeTab ? 0 : -1;
      tab.addEventListener("click", () => selectTab(id));
      tablist.append(tab);
    });

    const indicator = el("div", "tab-indicator");
    indicator.setAttribute("aria-hidden", "true");
    tablist.append(indicator);

    tablist.addEventListener("keydown", (event) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();

      const ids = guideTabs().map(([id]) => id);
      let index = ids.indexOf(activeTab);

      if (event.key === "ArrowLeft") index = (index - 1 + ids.length) % ids.length;
      if (event.key === "ArrowRight") index = (index + 1) % ids.length;
      if (event.key === "Home") index = 0;
      if (event.key === "End") index = ids.length - 1;

      selectTab(ids[index], true);
    });

    const panel = el("div", "panel");
    panel.id = "panel";
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("aria-labelledby", "tab-" + activeTab);
    panel.lang = guideLangCode;
    panel.tabIndex = 0;

    guideView.append(head, tablist, panel);
    renderPanel(panel);

    positionIndicator();
    requestAnimationFrame(positionIndicator);

    guideView.classList.remove("view-enter");
    void guideView.offsetWidth;
    guideView.classList.add("view-enter");
  }

  function positionIndicator() {
    const indicator = guideView.querySelector(".tab-indicator");
    const tab = guideView.querySelector('[role="tab"][aria-selected="true"]');

    if (!indicator || !tab) return;

    indicator.style.width = tab.offsetWidth + "px";
    indicator.style.transform =
      "translate3d(" + tab.offsetLeft + "px," + (tab.offsetTop + tab.offsetHeight - 2) + "px,0)";
  }

  function selectTab(id, focusTab) {
    if (!guideTabs().some(([tabId]) => tabId === id)) return;
    activeTab = id;

    guideView.querySelectorAll('[role="tab"]').forEach((tab) => {
      const selected = tab.dataset.tab === id;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
      if (selected && focusTab) tab.focus();
    });

    const panel = $("panel");
    if (panel) renderPanel(panel);
    positionIndicator();
  }

  function renderPanel(panel) {
    panel.replaceChildren();
    panel.setAttribute("aria-labelledby", "tab-" + activeTab);

    if (activeTab === "overview") renderOverview(panel);
    else if (activeTab === "mnemonics") renderMnemonics(panel);
    else if (activeTab === "explanations") renderExplanations(panel);
    else if (activeTab === "flashcards") renderFlashcards(panel);
    else if (activeTab.indexOf("section-") === 0) renderSection(panel, Number(activeTab.slice(8)));
    else renderQuiz(panel);

    panel.classList.remove("panel-enter");
    void panel.offsetWidth;
    panel.classList.add("panel-enter");
  }

  function pointList(items) {
    const list = el("ul", "points");
    items.forEach((item) => list.append(inlineNode("li", "", item)));
    return list;
  }

  function renderOverview(panel) {
    if (kit.summary) panel.append(markdownBlock("div", "lead", kit.summary));

    const ideas = kit.key_ideas || [];
    if (ideas.length) {
      const block = el("div", "block");
      block.append(el("h3", "sec-title", "Key ideas"), pointList(ideas));
      panel.append(block);
    }

    const takeaways = kit.takeaways || [];
    if (takeaways.length) {
      const box = el("div", "takeaways");
      box.append(el("h3", "sec-title", "Key takeaways"), pointList(takeaways));
      panel.append(box);
    }

    if (!panel.childElementCount) {
      panel.append(el("p", "empty-note", "This guide has no overview text."));
    }
  }

  function renderMnemonics(panel) {
    const items = kit.mnemonics || [];

    if (!items.length) {
      panel.append(el("p", "empty-note", "Apercu found no useful mnemonics in this material."));
      return;
    }

    const stack = el("div", "stack");

    items.forEach((item) => {
      const card = el("article", "card-item");

      if (item.concept) card.append(inlineNode("h3", "card-title", item.concept));
      if (item.mnemonic) card.append(markdownBlock("div", "cue", item.mnemonic));

      if (item.why_it_works) {
        card.append(markdownBlock("p", "note", "**Why it works:** " + item.why_it_works));
      }

      stack.append(card);
    });

    panel.append(stack);
  }

  function renderExplanations(panel) {
    const items = kit.explanations || [];

    if (!items.length) {
      panel.append(el("p", "empty-note", "Apercu found no explanations in this material."));
      return;
    }

    const stack = el("div", "stack");

    items.forEach((item) => {
      const card = el("article", "card-item");

      if (item.concept) card.append(inlineNode("h3", "card-title", item.concept));
      if (item.explanation) card.append(markdownBlock("div", "", item.explanation));

      if (item.example) {
        const example = el("div", "example");
        example.append(el("span", "", "Example"), markdownBlock("div", "", item.example));
        card.append(example);
      }

      stack.append(card);
    });

    panel.append(stack);
  }

  function renderFlashcards(panel) {
    const items = kit.flashcards || [];

    if (!items.length) {
      panel.append(el("p", "empty-note", "Apercu made no flashcards for this material."));
      return;
    }

    const stack = el("div", "stack");

    items.forEach((item, index) => {
      const card = el("article", "card-item flashcard");
      const answerId = "flash-answer-" + index;

      card.append(markdownBlock("div", "flash-q", item.question || ""));

      const toggle = el("button", "flash-toggle", "Show answer");
      toggle.type = "button";
      toggle.setAttribute("aria-expanded", "false");
      toggle.setAttribute("aria-controls", answerId);

      const answer = el("div", "flash-a");
      answer.id = answerId;
      answer.setAttribute("aria-hidden", "true");

      const inner = el("div", "flash-a-inner");
      inner.append(markdownBlock("div", "flash-md", item.answer || ""));
      answer.append(inner);

      toggle.addEventListener("click", () => {
        const open = card.classList.toggle("open");
        toggle.setAttribute("aria-expanded", String(open));
        toggle.textContent = open ? "Hide answer" : "Show answer";
        answer.setAttribute("aria-hidden", String(!open));
      });

      card.append(toggle, answer);
      stack.append(card);
    });

    panel.append(stack);
  }

  /* Extra AI sections and export */

  function renderSection(panel, index) {
    const sections = extraSections();
    const section = sections[index];

    if (!section) {
      panel.append(el("p", "empty-note", "This section is not available."));
      return;
    }

    const block = el("div", "block");
    block.append(el("h3", "sec-title", section.title || ""));
    block.append(markdownBlock("div", "md-body", section.body || ""));
    panel.append(block);
  }

  function buildGuideMarkdown() {
    const lines = [];
    const meta = [guideLevel, guideLanguage].filter(Boolean).join(", ");

    lines.push("# " + (kit.title || "Study guide"), "");
    if (meta) lines.push("_" + meta + "_", "");

    if (kit.summary) lines.push("## Overview", "", kit.summary, "");

    if ((kit.key_ideas || []).length) {
      lines.push("### Key ideas", "");
      kit.key_ideas.forEach((item) => lines.push("- " + item));
      lines.push("");
    }

    if ((kit.takeaways || []).length) {
      lines.push("### Key takeaways", "");
      kit.takeaways.forEach((item) => lines.push("- " + item));
      lines.push("");
    }

    extraSections().forEach((section) => lines.push("## " + section.title, "", section.body, ""));

    if ((kit.mnemonics || []).length) {
      lines.push("## Mnemonics", "");
      kit.mnemonics.forEach((item) => {
        lines.push("### " + item.concept, "", "**" + item.mnemonic + "**", "");
        if (item.why_it_works) lines.push("Why it works: " + item.why_it_works, "");
      });
    }

    if ((kit.explanations || []).length) {
      lines.push("## Explanations", "");
      kit.explanations.forEach((item) => {
        lines.push("### " + item.concept, "", item.explanation, "");
        if (item.example) lines.push("> Example: " + item.example, "");
      });
    }

    if ((kit.flashcards || []).length) {
      lines.push("## Flashcards", "");
      kit.flashcards.forEach((item, index) => {
        lines.push((index + 1) + ". **Q:** " + item.question, "   **A:** " + item.answer);
      });
      lines.push("");
    }

    if ((kit.quiz || []).length) {
      lines.push("## Quiz", "");
      kit.quiz.forEach((item, index) => {
        lines.push("### " + (index + 1) + ". " + item.question, "");
        (item.options || []).forEach((option, optionIndex) => {
          lines.push("- " + (OPTION_LETTERS[optionIndex] || optionIndex + 1) + ") " + option);
        });
        const correct = Number(item.answer_index);
        const letter = OPTION_LETTERS[correct] || String(correct + 1);
        lines.push("", "**Answer:** " + letter + (item.explanation ? " - " + item.explanation : ""), "");
      });
    }

    lines.push("---", "", "Made with Apercu. Check important facts against your source.", "");
    return lines.join("\n");
  }

  function downloadMarkdown() {
    if (!kit) return;

    const blob = new Blob([buildGuideMarkdown()], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const slug = String(kit.title || "apercu-study-guide")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "apercu-study-guide";
    const link = document.createElement("a");
    link.href = url;
    link.download = slug + ".md";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  /* Quiz */

  function renderQuiz(panel) {
    const items = kit.quiz || [];

    if (!items.length) {
      panel.append(el("p", "empty-note", "Apercu made no quiz questions for this material."));
      return;
    }

    const progress = el("div", "quiz-progress-wrap");
    const progressText = el("p", "quiz-progress-text", "0 of " + items.length + " answered");
    progressText.id = "quiz-progress-text";
    const track = el("div", "quiz-progress");
    const fill = el("div", "quiz-progress-fill");
    fill.id = "quiz-progress-fill";
    track.append(fill);
    progress.append(progressText, track);
    panel.append(progress);

    const stack = el("div", "stack");
    stack.id = "quiz-stack";

    items.forEach((item, questionIndex) => {
      const card = el("article", "card-item quiz-item");
      card.dataset.q = String(questionIndex);

      const question = el("h3", "quiz-q");
      question.append(el("span", "qnum", (questionIndex + 1) + "."));
      question.append(inlineNode("span", "q-text", " " + (item.question || "")));
      card.append(question);

      const options = el("div", "options");

      (item.options || []).forEach((text, optionIndex) => {
        const button = el("button", "option");
        button.type = "button";
        button.dataset.q = String(questionIndex);
        button.dataset.a = String(optionIndex);

        const letter = el("span", "opt-letter", OPTION_LETTERS[optionIndex] || String(optionIndex + 1));
        letter.setAttribute("aria-hidden", "true");

        button.append(letter, inlineNode("span", "", text));
        button.addEventListener("click", () => answerQuestion(questionIndex, optionIndex));
        options.append(button);
      });

      card.append(options);

      const feedback = el("p", "feedback");
      feedback.setAttribute("role", "status");
      feedback.hidden = true;
      card.append(feedback);

      stack.append(card);
    });

    const score = el("p", "score");
    score.id = "quiz-score";
    score.setAttribute("role", "status");
    score.hidden = true;
    stack.append(score);

    panel.append(stack);

    Object.keys(quizState).forEach((key) => applyAnswer(Number(key), false));
  }

  function answerQuestion(questionIndex, optionIndex) {
    if (quizState[questionIndex] !== undefined) return;
    quizState[questionIndex] = optionIndex;
    applyAnswer(questionIndex, true);
  }

  function applyAnswer(questionIndex, animate) {
    const stack = $("quiz-stack");
    if (!stack) return;

    const quiz = kit.quiz || [];
    const item = quiz[questionIndex];
    const chosen = quizState[questionIndex];
    if (!item || chosen === undefined) return;

    const correctIndex = Number(item.answer_index);

    stack.querySelectorAll(`.option[data-q="${questionIndex}"]`).forEach((button) => {
      const optionIndex = Number(button.dataset.a);
      button.disabled = true;
      if (optionIndex === correctIndex) button.classList.add("correct");
      else if (optionIndex === chosen) button.classList.add("wrong");
    });

    const card = stack.querySelector(`.quiz-item[data-q="${questionIndex}"]`);
    const feedback = card ? card.querySelector(".feedback") : null;

    if (feedback) {
      const isCorrect = chosen === correctIndex;
      feedback.replaceChildren();

      if (isCorrect) {
        feedback.append(el("strong", "ok", "Correct. "));
      } else {
        const letter = OPTION_LETTERS[correctIndex] || String(correctIndex + 1);
        feedback.append(
          el("strong", "bad", "Not quite. "),
          document.createTextNode("The correct answer is " + letter + ". ")
        );
      }

      if (item.explanation) feedback.append(inlineNode("span", "", item.explanation));
      feedback.hidden = false;

      if (animate) {
        feedback.classList.remove("feedback-enter");
        void feedback.offsetWidth;
        feedback.classList.add("feedback-enter");
      }
    }

    const progressText = $("quiz-progress-text");
    const progressFill = $("quiz-progress-fill");
    const answered = Object.keys(quizState).length;

    if (progressText) progressText.textContent = answered + " of " + quiz.length + " answered";
    if (progressFill) progressFill.style.width = Math.round((answered / quiz.length) * 100) + "%";

    const score = $("quiz-score");
    if (score) {
      if (answered === quiz.length) {
        const right = quiz.filter((q, index) => quizState[index] === Number(q.answer_index)).length;
        score.textContent = `You answered ${right} of ${quiz.length} correctly.`;
        score.hidden = false;

        if (animate) {
          score.classList.remove("feedback-enter");
          void score.offsetWidth;
          score.classList.add("feedback-enter");
        }
      }
    }
  }

  /* Build */

  async function buildGuide() {
    if (generating) return;

    generating = true;
    buildButton.disabled = true;
    buildButton.textContent = "Building guide...";
    clearNotice();

    try {
      let text = "";

      if (selectedFile) {
        renderLoading("Reading your file...");
        try {
          text = (await extractText(selectedFile)).trim();
        } catch (error) {
          const known = error && typeof error.message === "string" && error.message.indexOf(READER_LOAD_PREFIX) === 0;
          throw new Error(
            known
              ? error.message
              : "Apercu could not read that file. It may be damaged, password protected, or made of images with no text."
          );
        }
      } else {
        text = sourceInput.value.trim();
      }

      if (!text) {
        throw new Error(
          selectedFile
            ? "Apercu could not find any text in that file. Try another file or paste your notes."
            : "Add your notes or a file first."
        );
      }

      if (text.length < MIN_SOURCE_LENGTH) {
        throw new Error(`Add a little more text. A guide needs at least ${MIN_SOURCE_LENGTH} characters to work with.`);
      }

      if (text.length > MAX_SOURCE_LENGTH) text = text.slice(0, MAX_SOURCE_LENGTH);

      renderLoading();

      slowTimer = setTimeout(() => {
        const status = $("loading-text");
        if (status) status.textContent = "Still working. Longer notes can take a minute or two, so keep this page open.";
      }, SLOW_NOTICE_MS);

      const controller = new AbortController();
      abortTimer = setTimeout(() => controller.abort(), REQUEST_ABORT_MS);

      let response;
      try {
        response = await fetch("/api/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Requested-With": "apercu" },
          body: JSON.stringify({
            text,
            level: $("level").value,
            language: $("language").value
          }),
          signal: controller.signal
        });
      } catch (error) {
        if (error && error.name === "AbortError") throw new Error(TOO_SLOW_MESSAGE);
        throw new Error("Apercu could not reach the server. Check your connection and try again.");
      }

      let data = null;
      try {
        data = await response.json();
      } catch (error) {
        if (error && error.name === "AbortError") throw new Error(TOO_SLOW_MESSAGE);
        throw new Error("The server sent an answer Apercu could not read. Try again.");
      }

      if (!response.ok) {
        throw new Error(
          data && data.error ? data.error : "Apercu could not build the guide. Try again in a moment."
        );
      }

      kit = data;
      quizState = {};
      activeTab = "overview";
      guideLevel = LEVEL_LABELS[$("level").value] || "";
      guideLanguage = $("language").value;
      guideLangCode = LANGUAGE_CODES[guideLanguage] || "en";
      renderGuide();
    } catch (error) {
      showNotice(error && error.message ? error.message : "Apercu could not build the guide. Try again in a moment.");
      if (kit) renderGuide();
      else renderEmpty();
    } finally {
      clearTimeout(slowTimer);
      clearTimeout(abortTimer);
      generating = false;
      buildButton.disabled = false;
      buildButton.textContent = "Build study guide";
    }
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    buildGuide();
  });

  window.addEventListener("resize", () => requestAnimationFrame(positionIndicator));

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => requestAnimationFrame(positionIndicator));
  }

  updateFileView();
})();
