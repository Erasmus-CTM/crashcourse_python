/* CTM: the projects' browser-local saving and PDF/Markdown export controls,
 * shared by configured crashcourse pages. No student work is uploaded. */
(() => {
  'use strict';
  const config = globalThis.ctmWorkConfig;
  if (!config?.projectId || !config?.pageId || !Array.isArray(config.cells)) return;

  const prefix = `ctm-work-v1:${config.projectId}:`;
  const nameInput = document.getElementById('ctm-student-name');
  const notice = document.getElementById('ctm-work-notice');
  const notes = Array.from(document.querySelectorAll('textarea.ctm-note-field'));
  const pageTitle = `${config.title || 'Python Crashcourse'} — ${config.pageName || config.pageId}`;
  let printing = false;

  function read(key) {
    try { return localStorage.getItem(key); }
    catch (_error) {
      if (notice) notice.textContent = 'Local saving is unavailable: download your work.';
      return null;
    }
  }
  function store(key, value) {
    try {
      localStorage.setItem(key, value);
      if (notice) notice.textContent = 'Saved locally in this browser';
      return true;
    } catch (_error) {
      if (notice) notice.textContent = 'Local saving is unavailable: download your work.';
      return false;
    }
  }
  // These names match the earlier crashcourse update, so saved work stays usable.
  const noteKey = (element, index) => `${prefix}notes:${config.pageId}${index === 0 ? '' : ':' + element.id}`;
  notes.forEach((element, index) => {
    const key = noteKey(element, index);
    const saved = read(key);
    if (saved !== null) {
      element.value = saved;
      if (notice) notice.textContent = 'Written answers restored locally';
    }
    element.addEventListener('input', () => store(key, element.value));
  });
  if (nameInput) {
    const saved = read(`${prefix}studentName`);
    if (saved !== null) nameInput.value = saved;
    nameInput.addEventListener('input', () => store(`${prefix}studentName`, nameInput.value));
  }

  function collectWork() {
    const live = new Map();
    for (const cell of globalThis.ctmInteractiveCells || []) {
      if (cell?.options?.label) live.set(cell.options.label, cell);
      if (typeof cell?.ctmFlushSave === 'function') cell.ctmFlushSave();
    }
    const cells = config.cells.map(item => {
      const instance = live.get(item.label);
      const code = instance?.editor?.getValue() ?? read(`${prefix}code:${config.pageId}:${item.label}`);
      const output = instance?.outputCodeDiv?.textContent?.trim() || '';
      const pictures = [];
      for (const element of instance?.outputGraphDiv?.querySelectorAll('canvas, img, svg') || []) {
        try {
          const tag = element.tagName.toLowerCase();
          const alt = element.alt || `Plot for ${item.title}`;
          // Matplotlib's transparent mouse-interaction layer is not a plot.
          if (tag === 'canvas' && element.id.endsWith('rubberband')) continue;
          if (tag === 'canvas' && element.width > 0 && element.height > 0) {
            pictures.push({src: element.toDataURL('image/png'), alt});
          } else if (tag === 'img' && element.src) {
            pictures.push({src: element.src, alt});
          } else if (tag === 'svg') {
            const xml = new XMLSerializer().serializeToString(element);
            pictures.push({src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml), alt});
          }
        } catch (_error) { /* Unsupported or externally restricted images cannot be copied. */ }
      }
      return {label: item.label, title: item.title, code, output, pictures};
    });
    return {
      title: pageTitle,
      name: nameInput?.value.trim() || '',
      timestamp: new Date().toLocaleString(),
      cells,
      notes: notes.map(element => ({
        title: document.querySelector(`label[for="${element.id}"]`)?.textContent.trim() || 'Written answers / notes',
        answer: element.value
      }))
    };
  }

  function ready(work) {
    if (work.cells.some(cell => cell.code === null || cell.code === undefined)) {
      window.alert('Some Python editors have not loaded yet. Wait until the code boxes appear, then try again.');
      return false;
    }
    return true;
  }
  function fenceFor(text) {
    return '`'.repeat(Math.max(2, ...Array.from(text.matchAll(/`+/g), match => match[0].length)) + 1);
  }
  function toMarkdown(work) {
    const lines = [
      `# ${work.title} — Student Work`, '',
      `Student / group: ${work.name || '(not supplied)'}`, '',
      `Exported: ${work.timestamp}`, '',
      'Code is included even if it has not been run. This is not an automatically graded solution.', ''
    ];
    for (const cell of work.cells) {
      const fence = fenceFor(cell.code);
      lines.push(`## ${cell.title}`, '', `${fence}python`, cell.code, fence, '');
      if (cell.output) {
        const outputFence = fenceFor(cell.output);
        lines.push('Output from the last run (which may precede your latest edits):', '', `${outputFence}text`, cell.output, outputFence, '');
      }
    }
    for (const note of work.notes) lines.push(`## ${note.title}`, '', note.answer || '(no response)', '');
    lines.push('---', '', 'Plots are included in Print / Save as PDF if they are visible at export time. They are not embedded in this editable text backup. Saved Python code must be rerun after reopening the page.', '');
    return lines.join('\n');
  }
  function downloadMarkdown() {
    const work = collectWork();
    if (!ready(work)) return;
    const safe = text => text.replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60);
    const url = URL.createObjectURL(new Blob([toMarkdown(work)], {type: 'text/markdown;charset=utf-8'}));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `CTM-Crashcourse-${config.pageId}-${safe(work.name || 'student')}.md`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  function tag(parent, name, content, className) {
    const element = document.createElement(name);
    if (className) element.className = className;
    if (content !== undefined && content !== null) element.textContent = content;
    parent.appendChild(element);
    return element;
  }
  function cleanPrint() {
    document.body.classList.remove('ctm-printing');
    document.querySelectorAll('.ctm-print-report').forEach(element => element.remove());
    printing = false;
  }
  function buildPrintReport(work) {
    document.querySelectorAll('.ctm-print-report').forEach(element => element.remove());
    const report = tag(document.body, 'main', null, 'ctm-print-report');
    tag(report, 'h1', `${work.title} — Student Work`);
    tag(report, 'p', `Student / group: ${work.name || '(not supplied)'}`);
    tag(report, 'p', `Exported: ${work.timestamp}`);
    tag(report, 'p', 'Code and written answers as entered; this is not an automatically graded solution. Output is from the last run, which may precede the latest code edits.', 'ctm-print-help');
    for (const cell of work.cells) {
      const section = tag(report, 'section', null, 'ctm-print-task');
      tag(section, 'h2', cell.title);
      tag(section, 'h3', 'Python code');
      tag(section, 'pre', cell.code, 'ctm-print-code');
      if (cell.output) {
        tag(section, 'h3', 'Output from last run');
        tag(section, 'pre', cell.output, 'ctm-print-output');
      }
      for (const picture of cell.pictures) {
        const image = tag(section, 'img', null, 'ctm-print-plot');
        image.alt = picture.alt;
        image.src = picture.src;
      }
    }
    for (const note of work.notes) {
      const section = tag(report, 'section', null, 'ctm-print-task');
      tag(section, 'h2', note.title);
      tag(section, 'div', note.answer || '(no response)', 'ctm-print-answer');
    }
    return report;
  }
  async function printPDF() {
    if (printing) return;
    const work = collectWork();
    if (!ready(work)) return;
    printing = true;
    try {
      const report = buildPrintReport(work);
      const images = Array.from(report.querySelectorAll('img'));
      // Give the browser time to decode the plots before it takes the print snapshot.
      await Promise.race([
        Promise.all(images.map(image => typeof image.decode === 'function' ? image.decode().catch(() => {}) : Promise.resolve())),
        new Promise(resolve => setTimeout(resolve, 2000))
      ]);
      document.body.classList.add('ctm-printing');
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      window.print();
    } catch (_error) {
      cleanPrint();
      window.alert('The print dialog could not open. Download the editable Markdown copy to keep your work.');
    }
  }
  window.addEventListener('afterprint', cleanPrint);
  document.querySelectorAll('.ctm-save-pdf').forEach(button => button.addEventListener('click', printPDF));
  document.querySelectorAll('.ctm-download-md').forEach(button => button.addEventListener('click', downloadMarkdown));
})();
