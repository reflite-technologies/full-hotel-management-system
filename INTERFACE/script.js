const slides = [
    {
    image: "IMAGES/multi-property-management.webp",
    subtitle: "CENTRALISED MULTI-PROPERTY MANAGEMENT SYSTEM",
    title: "One Platform. Multiple Hotels. Unlimited Possibilities.",
    description: "Manage multiple hotel properties from a centralized system while maintaining organized operations, property-level access and complete control.",
    button: "Get Started"
    },
    {
    image: "IMAGES/hospitality.webp",
    subtitle: "THE FUTURE OF HOSPITALITY MANAGEMENT",
    title: "Smarter Hotel Management. Exceptional Guest Experience.",
    description: "Take control of your hotel operations with one powerful platform that streamlines your workflow and enhances guest satisfaction.",
    button: "Explore"
    },
    {
    image: "IMAGES/reception.webp",
    subtitle: "INTELLIGENT RESERVATION MANAGEMENT",
    title: "Every Reservation. Every Room. One seamless experience.",
    description: "simplify bookings, monitor room availability, manage guest check-ins and checkouts and keep every reservation organized in real time",
    button: "Manage Reservations"
    },
    {
    image: "IMAGES/analytics.webp",
    subtitle: "INSIGHTS THAT DRIVES GROWTH",
    title: "Turn Hotel Data Into Smarter Decisions.",
    description: "Get a clear picture of your hotel's performance with intelligent reports, revenue insights, occupancy tracking and real-time operational analytics",
    button: "Discover Analytics"
    },
]
let currentSlide = 0;
let slideInterval;

const heroBg = document.getElementById('heroBg');
const subtitle = document.getElementById('heroSubtitle');
const title = document.getElementById('heroTitle');
const description = document.getElementById('heroDescription');
const button = document.getElementById('heroButton');
const indicators = document.getElementById('heroIndicators');
const heroContent = document.getElementById('heroContent');
const mobileHeroQuery = window.matchMedia('(max-width: 560px)');

function updateHeroBackground(slide) {
    if (mobileHeroQuery.matches) {
        heroBg.style.backgroundImage = 'none';
        heroBg.style.animation = 'none';
        return;
    }

    heroBg.style.animation = 'none';
    void heroBg.offsetWidth;
    heroBg.style.backgroundImage = `url("${slide.image}")`;
    heroBg.style.animation = "zoomout 7s ease-out forwards";
}

mobileHeroQuery.addEventListener('change', () => {
    updateHeroBackground(slides[currentSlide]);
});

//create indicators
function createIndicators() {
    indicators.innerHTML = '';

    slides.forEach((slide, index) => {
        const indicator = document.createElement('div');
        indicator.type = 'div';
        indicator.className = 'indicator';
        indicator.setAttribute('aria-label', `Show slide ${index + 1}`);

        const selectSlide = () => {
            showSlide(index);
            restartInterval();
        };
        indicator.addEventListener('pointerenter', selectSlide);
        indicator.addEventListener('focus', selectSlide);
        indicator.addEventListener('click', selectSlide);
        indicators.appendChild(indicator);
    });
}

//slideshow
function showSlide(index = currentSlide) {
    currentSlide = (index + slides.length) % slides.length;
    const slide = slides[currentSlide];
    updateHeroBackground(slide);
    //restart text animation
    heroContent.classList.remove('animate');
    void heroContent.offsetWidth;
    subtitle.textContent = slide.subtitle;
    title.textContent = slide.title;
    description.textContent = slide.description;
    button.textContent = slide.button;

    heroContent.classList.add('animate');

    //update indicator
    document.querySelectorAll('.indicator').forEach((item, i) => {
        item.classList.toggle('active', i === currentSlide);
    });
}
function nextSlide() {
    showSlide(currentSlide + 1);
}
function prevSlide() {
    showSlide(currentSlide - 1);
}
function restartInterval() {
    clearInterval(slideInterval);
    slideInterval = setInterval(nextSlide, 7000);
}
document.getElementById('nextSlide').addEventListener('click', () => {
    nextSlide();
    restartInterval();
});
document.getElementById("prevSlide").addEventListener('click', () => {
    prevSlide();
    restartInterval();
});
createIndicators();
showSlide(0);
restartInterval();

const managementEl = document.getElementById('management');
const reservationEl = document.getElementById('reservation');
const roomsEl = document.getElementById('room');
const operationsEl = document.getElementById('operations');
const managementContent = document.getElementById('display-management');
const reservationContent = document.getElementById('display-reservation');
const roomsContent = document.getElementById('display-room');
const operationsContent = document.getElementById('display-operations');

managementEl.addEventListener('click', () => {
    managementContent.style.display = 'block';
    reservationContent.style.display = 'none';
    roomsContent.style.display = 'none';
    operationsContent.style.display = 'none';
    managementEl.classList.add('active');
    reservationEl.classList.remove('active');
    roomsEl.classList.remove('active');
    operationsEl.classList.remove('active');
});
reservationEl.addEventListener('click', () => {
    managementContent.style.display = 'none';
    reservationContent.style.display = 'block';
    roomsContent.style.display = 'none';
    operationsContent.style.display = 'none';
    managementEl.classList.remove('active');
    reservationEl.classList.add('active');
    roomsEl.classList.remove('active');
    operationsEl.classList.remove('active');
}); 
roomsEl.addEventListener('click', () => {
    managementContent.style.display = 'none';
    reservationContent.style.display = 'none';
    roomsContent.style.display = 'block';
    operationsContent.style.display = 'none';
    managementEl.classList.remove('active');
    reservationEl.classList.remove('active');
    roomsEl.classList.add('active');
    operationsEl.classList.remove('active');
});
operationsEl.addEventListener('click', () => {
    managementContent.style.display = 'none';
    reservationContent.style.display = 'none';
    roomsContent.style.display = 'none';
    operationsContent.style.display = 'block';
    managementEl.classList.remove('active');
    reservationEl.classList.remove('active');
    roomsEl.classList.remove('active');
    operationsEl.classList.add('active');
});

const coreFeaturesHeading = document.querySelector('.core-features-heading');
const coreFeatures = document.querySelectorAll('.core-feature');

if (coreFeaturesHeading && 'IntersectionObserver' in window) {
    coreFeaturesHeading.classList.add('reveal-ready');
    coreFeatures.forEach((feature, index) => {
        feature.style.setProperty('--feature-delay', `${index * 100}ms`);
        feature.classList.add('reveal-ready');
    });

    const coreFeaturesObserver = new IntersectionObserver((entries, observer) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                entry.target.classList.add('is-visible');
                observer.unobserve(entry.target);
            }
        });
    }, {
        threshold: 0.16,
        rootMargin: '0px 0px -40px'
    });

    coreFeaturesObserver.observe(coreFeaturesHeading);
    coreFeatures.forEach(feature => coreFeaturesObserver.observe(feature));
}

const revealTargets = [
    document.querySelector('.about-section'),
    document.querySelector('.culture-section'),
    document.querySelector('.contact-section'),
    ...document.querySelectorAll('.product-card')
];

document.querySelectorAll('.product-card').forEach((card, index) => {
    card.style.setProperty('--product-delay', `${index * 140}ms`);
});

if ('IntersectionObserver' in window) {
    revealTargets.filter(Boolean).forEach(target => target.classList.add('reveal-ready'));

    const sectionObserver = new IntersectionObserver((entries, observer) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                entry.target.classList.add('is-visible');
                observer.unobserve(entry.target);
            }
        });
    }, {
        threshold: 0.14,
        rootMargin: '0px 0px -35px'
    });

    revealTargets.filter(Boolean).forEach(target => sectionObserver.observe(target));
}

const primaryNavigation = document.getElementById('primaryNavigation');
const menuToggle = document.querySelector('.menu-toggle');
const navLinks = [...document.querySelectorAll('header nav a')];

function closeMobileNavigation() {
    primaryNavigation.classList.remove('is-open');
    menuToggle.setAttribute('aria-expanded', 'false');
    menuToggle.setAttribute('aria-label', 'Open navigation menu');
}

menuToggle.addEventListener('click', () => {
    const isExpanded = menuToggle.getAttribute('aria-expanded') === 'true';
    menuToggle.setAttribute('aria-expanded', String(!isExpanded));
    menuToggle.setAttribute('aria-label', isExpanded ? 'Open navigation menu' : 'Close navigation menu');
    primaryNavigation.classList.toggle('is-open', !isExpanded);
});

navLinks.forEach(link => link.addEventListener('click', closeMobileNavigation));
document.addEventListener('keydown', event => {
    if (event.key === 'Escape') closeMobileNavigation();
});
window.addEventListener('resize', () => {
    if (window.innerWidth > 900) closeMobileNavigation();
});

const navSections = navLinks
    .map(link => document.querySelector(link.getAttribute('href')))
    .filter(Boolean);

if ('IntersectionObserver' in window && navSections.length) {
    const navObserver = new IntersectionObserver(entries => {
        const visible = entries
            .filter(entry => entry.isIntersecting)
            .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];

        if (!visible) return;
        navLinks.forEach(link => {
            link.classList.toggle('active', link.getAttribute('href') === `#${visible.target.id}`);
        });
    }, {
        threshold: [0.2, 0.45, 0.7],
        rootMargin: '-100px 0px -55%'
    });

    navSections.forEach(section => navObserver.observe(section));
}