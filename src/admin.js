import { validatePasswordChange } from './admin-password.js';
import { cleanSettings, RATE_PAPERS } from './settings.js';
import { $, el } from './dom.js';

function showAdmin(text) {
  $('admin-message').textContent = text;
  $('admin-message').hidden = !text;
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    credentials: 'same-origin',
    cache: 'no-store',
    ...options,
    headers: { 'Content-Type': 'application/json', ...options.headers },
  });
  let data = {};
  try {
    data = await response.json();
  } catch {}
  if (!response.ok) {
    const error = new Error(
      response.status === 429
        ? 'Terlalu banyak percobaan. Coba lagi nanti.'
        : response.status === 401
          ? 'Sesi tidak aktif atau kata sandi salah.'
          : 'Permintaan gagal. Periksa koneksi dan coba lagi.',
    );
    error.status = response.status;
    throw error;
  }
  return data;
}
export function initAdmin(applySettings) {
  for (const paper of RATE_PAPERS) {
    const row = el('div', { class: 'paper-rate' });
    row.append(el('span', {}, paper));
    for (const [key, label] of [
      ['bwPrice', 'Hitam putih'],
      ['colorPrice', 'Warna'],
    ])
      row.append(
        el('input', {
          id: `rate-${paper}-${key}`,
          type: 'number',
          min: 0,
          max: 10000000,
          step: 1,
          placeholder: 'Tarif dasar',
          'aria-label': `Tarif ${paper} ${label}`,
        }),
      );
    $('paper-rates-fields').append(row);
  }
  async function openAdmin() {
    showAdmin('');
    $('login-form').hidden = true;
    $('admin-form').hidden = true;
    $('password-details').hidden = true;
    $('admin-dialog').showModal();
    try {
      await api('/api/admin/session');
      setAdminAuthenticated(true);
    } catch (error) {
      setAdminAuthenticated(false);
      if (error.status !== 401) showAdmin(error.message);
    }
  }
  function setAdminAuthenticated(authenticated) {
    $('login-form').hidden = authenticated;
    $('admin-form').hidden = !authenticated;
    $('password-details').hidden = !authenticated;
    if (!authenticated) {
      $('password-form').reset();
      $('password-details').open = false;
    }
  }
  $('admin-open').addEventListener('click', openAdmin);
  $('admin-close').addEventListener('click', () => {
    $('admin-password').value = '';
    $('admin-dialog').close();
  });
  $('admin-dialog').addEventListener('close', () => {
    $('admin-password').value = '';
    $('password-form').reset();
    $('password-details').open = false;
    showAdmin('');
  });
  $('password-details').addEventListener('toggle', () => {
    if (!$('password-details').open) $('password-form').reset();
  });
  $('login-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    showAdmin('');
    const button = $('login-form').querySelector('button');
    button.disabled = true;
    try {
      await api('/api/admin/login', {
        method: 'POST',
        body: JSON.stringify({ password: $('admin-password').value }),
      });
      $('admin-password').value = '';
      setAdminAuthenticated(true);
    } catch (error) {
      showAdmin(error.message);
    } finally {
      button.disabled = false;
    }
  });
  $('admin-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = $('admin-form').querySelector('button[type=submit]');
    if (button.disabled) return;
    showAdmin('');
    button.disabled = true;
    try {
      const threshold = Number($('threshold').value),
        bwPrice = Number($('bw-price').value),
        colorPrice = Number($('color-price').value);
      const paperRates = {};
      for (const paper of RATE_PAPERS) {
        const bw = $(`rate-${paper}-bwPrice`).value,
          color = $(`rate-${paper}-colorPrice`).value;
        if (!bw && !color) continue;
        if (!bw || !color)
          throw new Error(`Isi kedua tarif ${paper}, atau kosongkan keduanya untuk tarif dasar.`);
        paperRates[paper] = { bwPrice: Number(bw), colorPrice: Number(color) };
      }
      const value = cleanSettings({ threshold, bwPrice, colorPrice, paperRates });
      const result = await api('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify(value),
      });
      applySettings(result.settings);
      showAdmin(
        'Pengaturan disimpan. Deteksi otomatis diperbarui; pilihan warna manual tetap digunakan. Perubahan mungkin belum langsung muncul di perangkat lain.',
      );
    } catch (error) {
      showAdmin(error.message);
      if (error.status === 401) setAdminAuthenticated(false);
    } finally {
      button.disabled = false;
    }
  });
  $('password-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    showAdmin('');
    const currentPassword = $('current-password').value,
      newPassword = $('new-password').value;
    const validation = validatePasswordChange(currentPassword, newPassword, $('confirm-password').value);
    if (validation) {
      showAdmin(validation);
      return;
    }
    const button = $('password-form').querySelector('button[type=submit]');
    button.disabled = true;
    try {
      await api('/api/admin/password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setAdminAuthenticated(false);
      showAdmin('Kata sandi berhasil diubah. Masuk kembali dengan kata sandi baru.');
    } catch (error) {
      if (error.status === 401 || error.status === 409) {
        setAdminAuthenticated(false);
        showAdmin('Sesi berakhir atau kata sandi telah berubah. Masuk kembali.');
      } else if (error.status === 403)
        showAdmin('Kata sandi saat ini salah atau permintaan tidak diizinkan.');
      else if (error.status === 400)
        showAdmin('Kata sandi baru harus berbeda dari sebelumnya dan terdiri dari 12–256 karakter.');
      else showAdmin(error.message);
    } finally {
      button.disabled = false;
    }
  });
  $('admin-logout').addEventListener('click', async () => {
    try {
      await api('/api/admin/logout', { method: 'POST' });
      setAdminAuthenticated(false);
      showAdmin('Anda telah keluar.');
    } catch (error) {
      showAdmin(error.message);
    }
  });
}
