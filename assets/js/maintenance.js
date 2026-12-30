// Target date/time comes from Admin -> Settings -> Maintenance Mode -> Expected back.
// Stored as a datetime-local value (e.g. "2026-07-20T18:30"), which the
// JS Date constructor parses directly as a local date/time.
const targetDate = new Date(window.EMS_MAINT_ETA);

function updateCountdown() {
    const now = new Date();
    const difference = targetDate - now;

    if (isNaN(difference) || difference <= 0) {
        document.getElementById('days').textContent = '00';
        document.getElementById('hours').textContent = '00';
        document.getElementById('minutes').textContent = '00';
        document.getElementById('seconds').textContent = '00';
        return;
    }

    const days    = Math.floor(difference / (1000 * 60 * 60 * 24));
    const hours   = Math.floor((difference % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    const minutes = Math.floor((difference % (1000 * 60 * 60)) / (1000 * 60));
    const seconds = Math.floor((difference % (1000 * 60)) / 1000);

    document.getElementById('days').textContent    = days.toString().padStart(2, '0');
    document.getElementById('hours').textContent   = hours.toString().padStart(2, '0');
    document.getElementById('minutes').textContent = minutes.toString().padStart(2, '0');
    document.getElementById('seconds').textContent = seconds.toString().padStart(2, '0');
}

updateCountdown();
setInterval(updateCountdown, 1000);
