(() => {
    const root = document.documentElement;
    const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const minimumSkeletonDuration = motionPreference.matches ? 0 : 320;
    const navigationDelay = motionPreference.matches ? 0 : 140;
    const startedAt = performance.now();
    const overlay = document.createElement('div');
    overlay.className = 'page-transition-layer';
    overlay.setAttribute('aria-hidden', 'true');
    overlay.innerHTML = `
        <div class="page-transition-skeleton">
            <div class="page-skeleton-header"><i></i><i></i><i></i></div>
            <div class="page-skeleton-heading"><i></i><i></i></div>
            <div class="page-skeleton-cards"><i></i><i></i><i></i></div>
            <div class="page-skeleton-content"><i></i><i></i><i></i><i></i></div>
        </div>`;
    document.body.append(overlay);
    root.classList.add('page-transition-entering');

    let pendingInitialFetches = 0;
    let initialCaptureComplete = false;
    let domReady = document.readyState !== 'loading';
    let hideTimer;
    let removalTimer;
    const originalFetch = window.fetch;

    function hideSkeleton() {
        const remainingDuration = Math.max(0, minimumSkeletonDuration - (performance.now() - startedAt));
        clearTimeout(hideTimer);
        hideTimer = window.setTimeout(() => {
            root.classList.remove('page-transition-entering', 'page-transition-leaving');
            root.classList.add('page-transition-ready');
            overlay.classList.add('is-hidden');
            removalTimer = window.setTimeout(() => overlay.remove(), motionPreference.matches ? 0 : 260);
        }, remainingDuration);
    }

    function finishIfReady() {
        if (domReady && initialCaptureComplete && pendingInitialFetches === 0) hideSkeleton();
    }

    if (typeof originalFetch === 'function') {
        window.fetch = function (...args) {
            if (initialCaptureComplete) return originalFetch.apply(this, args);

            pendingInitialFetches += 1;
            return originalFetch.apply(this, args).finally(() => {
                pendingInitialFetches -= 1;
                finishIfReady();
            });
        };
    }

    function completeInitialCapture() {
        domReady = true;
        window.setTimeout(() => {
            initialCaptureComplete = true;
            if (typeof originalFetch === 'function') window.fetch = originalFetch;
            finishIfReady();
        }, 0);
    }

    if (domReady) completeInitialCapture();
    else document.addEventListener('DOMContentLoaded', completeInitialCapture, { once: true });

    window.setTimeout(() => {
        initialCaptureComplete = true;
        if (typeof originalFetch === 'function') window.fetch = originalFetch;
        finishIfReady();
    }, 10000);

    window.addEventListener('pageshow', (event) => {
        if (!event.persisted) return;
        clearTimeout(hideTimer);
        clearTimeout(removalTimer);
        root.classList.remove('page-transition-entering', 'page-transition-leaving');
        root.classList.add('page-transition-ready');
        overlay.remove();
    });

    document.addEventListener('click', (event) => {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
            return;
        }

        const anchor = event.target.closest('a[href]');
        if (!anchor || anchor.hasAttribute('download') || anchor.hasAttribute('data-no-page-transition')) return;
        if (anchor.target && anchor.target !== '_self') return;

        const destination = new URL(anchor.href, window.location.href);
        const current = new URL(window.location.href);
        if (destination.origin !== current.origin) return;
        if (
            destination.pathname === current.pathname &&
            destination.search === current.search &&
            destination.hash !== current.hash
        ) return;
        if (destination.href === current.href) return;

        event.preventDefault();
        clearTimeout(hideTimer);
        clearTimeout(removalTimer);
        overlay.classList.remove('is-hidden');
        root.classList.remove('page-transition-entering', 'page-transition-ready');
        root.classList.add('page-transition-leaving');
        window.setTimeout(() => window.location.assign(destination.href), navigationDelay);
    });
})();
