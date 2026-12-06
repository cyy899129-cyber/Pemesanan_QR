(function () {
  const config = window.CANTEEN_CONFIG || {};
  const sdkReady = Boolean(window.supabase && typeof window.supabase.createClient === 'function');
  const configured = Boolean(
    config.supabaseUrl &&
    config.supabaseAnonKey &&
    !config.supabaseUrl.includes('YOUR_PROJECT_ID') &&
    !config.supabaseAnonKey.includes('YOUR_SUPABASE_ANON_KEY')
  );
  let client = null;
  let error = '';

  if (!sdkReady) {
    error = 'Supabase SDK tidak dapat dimuat. Periksa koneksi internet lalu muat ulang aplikasi.';
  } else if (!configured) {
    error = 'Konfigurasi Supabase belum diisi. Isi URL proyek dan anon key di js/config.js.';
  } else {
    try {
      const url = new URL(config.supabaseUrl);
      if (url.protocol !== 'https:' && url.protocol !== 'http:') {
        throw new Error('Gunakan URL Supabase dengan protokol HTTPS.');
      }
      client = window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey);
    } catch (setupError) {
      error = `Konfigurasi Supabase tidak valid: ${setupError.message}`;
    }
  }

  window.CanteenDB = {
    client,
    ready: Boolean(client),
    error
  };
})();
