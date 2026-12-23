(function () {
    function escapeHtml(value) {
        return String(value ?? '').replace(/[&<>"']/g, (character) => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        })[character]);
    }

    function generatedLabel() {
        return new Intl.DateTimeFormat(undefined, {
            dateStyle: 'medium',
            timeStyle: 'short'
        }).format(new Date());
    }

    async function getLogoDataUri() {
        try {
            const response = await fetch('../IMAGES/logo.png');
            if (!response.ok) return '';
            const bytes = new Uint8Array(await response.arrayBuffer());
            let binary = '';
            for (let offset = 0; offset < bytes.length; offset += 0x8000) {
                binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
            }
            return `data:image/png;base64,${btoa(binary)}`;
        } catch (error) {
            return '';
        }
    }

    async function open(options) {
        const reportWindow = window.open('', '_blank', 'width=900,height=1000');
        if (!reportWindow) throw new Error('Allow pop-ups to export this report as PDF.');

        const title = escapeHtml(options.title || 'Reports & Analytics');
        const property = escapeHtml(options.property || '');
        const period = escapeHtml(options.period || 'All available history');
        const generated = escapeHtml(options.generated || generatedLabel());
        const logoDataUri = await getLogoDataUri();
        const logo = logoDataUri
            ? `<img src="${logoDataUri}" alt="REFLITE logo">`
            : `<img src="../IMAGES/logo.png" alt="REFLITE logo">`;
        const sections = (Array.isArray(options.sections) ? options.sections : []).map((section) => {
            const columns = Array.isArray(section.columns) ? section.columns : [];
            const rows = Array.isArray(section.rows) ? section.rows : [];
            const head = columns.map((column) => `<th>${escapeHtml(column.label || column)}</th>`).join('');
            const body = rows.length
                ? rows.map((row) => `<tr>${columns.map((column, index) => {
                    const key = column.key;
                    const value = key === undefined ? (Array.isArray(row) ? row[index] : '') : row[key];
                    return `<td>${escapeHtml(value ?? '—')}</td>`;
                }).join('')}</tr>`).join('')
                : `<tr><td colspan="${Math.max(columns.length, 1)}" class="empty">No report data.</td></tr>`;
            return `<section class="section"><h2>${escapeHtml(section.title)}</h2>
                <table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></section>`;
        }).join('');

        reportWindow.document.open();
        reportWindow.document.write(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${title}</title>
<style>
@page{size:A4;margin:14mm}
*{box-sizing:border-box}
body{margin:0;color:#172a35;font:12px/1.45 Arial,sans-serif}
.brand{display:flex;align-items:center;gap:14px;padding-bottom:14px;border-bottom:3px solid #1685ee}
.brand img{width:72px;height:72px;object-fit:contain}
.brand h1,.brand h2,.brand p{margin:0}
.brand h1{font-size:20px}.brand p{color:#536779;font-size:12px}
.report-title{margin-left:auto;text-align:right}
.report-title h2{font-size:16px;color:#1685ee}.report-title p{margin-top:2px}
.report-meta{margin:14px 0 0}.report-meta p{margin:3px 0}
.report-meta strong{color:#172a35}
.section{margin-top:20px;break-inside:avoid}
.section h2{margin:0 0 10px;color:#1685ee;font-size:16px}
table{width:100%;border-collapse:collapse;font-size:11px}
th,td{padding:8px;border:1px solid #dbe3e7;text-align:left;vertical-align:top}
th{background:#edf4fa;font-weight:700}tr{break-inside:avoid}
.empty{text-align:center;color:#687983}
.footer{margin-top:22px;padding-top:8px;border-top:1px solid #dbe3e7;color:#536779;font-size:10px;text-align:left}
@media print{body{print-color-adjust:exact}.section{break-inside:auto}}
</style></head><body>
<header class="brand">
${logo}
<div><h1>Reflite Technologies</h1><p>Technology . Creativity . Innovation</p></div>
<div class="report-title"><h2>${title}</h2></div>
</header>
<div class="report-meta">
${property ? `<p><strong>Property:</strong> ${property}</p>` : ''}
<p><strong>Reporting period:</strong> ${period}</p>
<p><strong>Generated:</strong> ${generated}</p>
</div>
${sections}
<footer class="footer">Reflite Technologies · Technology . Creativity . Innovation</footer>
<script>window.onload=()=>window.print();<\/script></body></html>`);
        reportWindow.document.close();
        reportWindow.onload = () => reportWindow.print();
        return reportWindow;
    }

    window.RefliteReportPdf = { open };
})();
