(function () {
    const tableSelector = 'table';
    const pageSizes = [10, 25, 50, 100];

    function hasExistingPagination(table) {
        const section = table.closest('section');
        return Boolean(section?.querySelector(
            '.pagination, [class*="pagination"], [id$="-pagination"]'
        ));
    }

    function setupTable(table) {
        const body = table.tBodies[0];
        if (!body || !table.tHead || table.dataset.tableToolsReady === 'true') return;

        table.dataset.tableToolsReady = 'true';
        let currentPage = 1;
        let pageSize = 10;
        let gridView = false;
        const hasPagination = !hasExistingPagination(table);
        const toolbar = document.createElement('div');
        toolbar.className = 'table-tools-toolbar';

        const viewButton = document.createElement('button');
        viewButton.className = 'table-tools-view-toggle';
        viewButton.type = 'button';
        viewButton.setAttribute('aria-pressed', 'false');
        viewButton.textContent = 'Grid view';
        toolbar.append(viewButton);

        let pageSizeSelect;
        let summary;
        let previousButton;
        let nextButton;
        let pagination;

        if (hasPagination) {
            const pageSizeLabel = document.createElement('label');
            pageSizeLabel.className = 'table-tools-page-size';
            pageSizeLabel.append(document.createTextNode('Rows '));

            pageSizeSelect = document.createElement('select');
            pageSizeSelect.setAttribute('aria-label', 'Rows per page');
            pageSizes.forEach((size) => {
                const option = document.createElement('option');
                option.value = String(size);
                option.textContent = String(size);
                pageSizeSelect.append(option);
            });
            pageSizeLabel.append(pageSizeSelect);
            toolbar.prepend(pageSizeLabel);

            pagination = document.createElement('nav');
            pagination.className = 'table-tools-pagination';
            pagination.setAttribute('aria-label', 'Table pages');

            summary = document.createElement('span');
            summary.setAttribute('aria-live', 'polite');
            previousButton = document.createElement('button');
            previousButton.type = 'button';
            previousButton.textContent = 'Previous';
            nextButton = document.createElement('button');
            nextButton.type = 'button';
            nextButton.textContent = 'Next';
            const buttons = document.createElement('div');
            buttons.className = 'table-tools-pagination-buttons';
            buttons.append(previousButton, nextButton);
            pagination.append(summary, buttons);
        }

        const tableContainer = table.parentElement;
        tableContainer?.before(toolbar);
        if (pagination) tableContainer?.after(pagination);

        function render() {
            const rows = Array.from(table.tBodies[0]?.rows || []);
            rows.forEach((row) => row.removeAttribute('data-table-page-hidden'));

            const visibleRows = rows.filter((row) =>
                !row.hidden && row.style.display !== 'none'
            );
            const pageCount = Math.max(1, Math.ceil(visibleRows.length / pageSize));
            currentPage = Math.min(currentPage, pageCount);

            if (hasPagination) {
                const firstIndex = (currentPage - 1) * pageSize;
                const lastIndex = Math.min(firstIndex + pageSize, visibleRows.length);
                visibleRows.forEach((row, index) => {
                    if (index < firstIndex || index >= lastIndex) {
                        row.setAttribute('data-table-page-hidden', '');
                    }
                });
                summary.textContent = visibleRows.length
                    ? `Showing ${firstIndex + 1}-${lastIndex} of ${visibleRows.length}`
                    : 'Showing 0 of 0';
                previousButton.disabled = currentPage <= 1;
                nextButton.disabled = currentPage >= pageCount;
            }

            const headers = Array.from(table.tHead.rows).flatMap((row) =>
                Array.from(row.cells).map((cell) => cell.textContent.trim())
            );
            rows.forEach((row) => {
                Array.from(row.cells).forEach((cell, index) => {
                    if (cell.colSpan === 1 && headers[index]) {
                        cell.dataset.tableLabel = headers[index];
                    }
                });
            });
        }

        viewButton.addEventListener('click', () => {
            gridView = !gridView;
            table.classList.toggle('table-tools-grid', gridView);
            viewButton.setAttribute('aria-pressed', String(gridView));
            viewButton.textContent = gridView ? 'Table view' : 'Grid view';
        });

        if (hasPagination) {
            pageSizeSelect.addEventListener('change', () => {
                pageSize = Number(pageSizeSelect.value);
                currentPage = 1;
                render();
            });
            previousButton.addEventListener('click', () => {
                currentPage = Math.max(1, currentPage - 1);
                render();
            });
            nextButton.addEventListener('click', () => {
                currentPage += 1;
                render();
            });
        }

        const observer = new MutationObserver(render);
        observer.observe(table, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['hidden', 'style']
        });
        render();
    }

    function initialize() {
        document.querySelectorAll(tableSelector).forEach(setupTable);

        const pageObserver = new MutationObserver((mutations) => {
            mutations.forEach((mutation) => {
                mutation.addedNodes.forEach((node) => {
                    if (!(node instanceof Element)) return;
                    const table = node.matches(tableSelector) ? node : node.closest(tableSelector);
                    if (table) setupTable(table);
                    node.querySelectorAll(tableSelector).forEach(setupTable);
                });
            });
        });
        pageObserver.observe(document.body, { childList: true, subtree: true });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initialize, { once: true });
    } else {
        initialize();
    }
})();
