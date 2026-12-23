const hotelForm = document.getElementById('hotel-form');
const logoInput = document.getElementById('hotel-logo');
const formMessage = document.getElementById('hotel-form-message');
const submitButton = document.getElementById('submit-hotel');
const paymentMethodInput = document.getElementById('hotel-payment-method');
const mpesaPhoneInput = document.getElementById('mpesa-phone');
const mpesaPhoneField = document.getElementById('mpesa-payment-phone-field');
const paymentMethodHint = document.getElementById('payment-method-hint');
const maximumLogoBytes = 1.5 * 1024 * 1024;
const API_BASE_URL = ['localhost', '127.0.0.1'].includes(window.location.hostname) &&
    window.location.port !== '5000'
    ? `http://${window.location.hostname}:5000/api`
    : '/api';

function showFormMessage(message, type) {
    formMessage.textContent = message;
    formMessage.className = type === 'success' ? 'success-message' : 'error-message';
    formMessage.hidden = false;
}

function readLogoAsDataUrl(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.addEventListener('load', () => {
            if (typeof reader.result !== 'string') {
                reject(new Error('Unable to read the selected logo.'));
                return;
            }
            resolve(reader.result);
        });
        reader.addEventListener('error', () => reject(new Error('Unable to read the selected logo.')));
        reader.readAsDataURL(file);
    });
}

function updatePaymentMethodFields() {
    const usesMpesa = paymentMethodInput.value === 'mpesa';
    mpesaPhoneField.hidden = !usesMpesa;
    mpesaPhoneInput.disabled = !usesMpesa;
    mpesaPhoneInput.required = usesMpesa;
    submitButton.textContent = usesMpesa ? 'Pay and Submit Registration' : 'Submit Cash Registration';
    paymentMethodHint.textContent = usesMpesa
        ? 'An M-Pesa payment request will be sent immediately.'
        : 'Cash payment must be received and manually verified by a Super Admin before the hotel is added.';
}

paymentMethodInput.addEventListener('change', updatePaymentMethodFields);
updatePaymentMethodFields();

hotelForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    formMessage.hidden = true;

    if (!hotelForm.reportValidity()) return;

    const logoFile = logoInput.files[0];
    if (!logoFile) {
        showFormMessage('Please choose a hotel logo.', 'error');
        return;
    }
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(logoFile.type)) {
        showFormMessage('Choose a PNG, JPEG or WebP image.', 'error');
        return;
    }
    if (logoFile.size > maximumLogoBytes) {
        showFormMessage('The logo must be 1.5 MB or smaller.', 'error');
        return;
    }

    submitButton.disabled = true;
    try {
        const logo = await readLogoAsDataUrl(logoFile);
        const payload = {
            hotel_name: document.getElementById('hotel-name').value.trim(),
            location: document.getElementById('hotel-location').value.trim(),
            website: document.getElementById('hotel-website').value.trim(),
            business_email: document.getElementById('hotel-email').value.trim(),
            hotel_phone_number: document.getElementById('hotel-phone').value.trim(),
            payment_method: paymentMethodInput.value,
            plan_code: document.getElementById('hotel-plan').value,
            logo
        };
        if (paymentMethodInput.value === 'mpesa') {
            payload.mpesa_phone_number = mpesaPhoneInput.value.trim();
        }
        const response = await fetch(`${API_BASE_URL}/hotels`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.message || 'Unable to submit hotel details.');
        }

        hotelForm.reset();
        updatePaymentMethodFields();
        showFormMessage(data.message || 'Hotel submitted successfully.', 'success');
    } catch (error) {
        console.error('Hotel submission failed:', error);
        showFormMessage(error.message || 'Unable to connect to the hotel server.', 'error');
    } finally {
        submitButton.disabled = false;
    }
});