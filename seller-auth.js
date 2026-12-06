(() => {
  const db = window.CanteenDB;
  const message = document.getElementById('auth-message');
  const configError = document.getElementById('auth-config-error');
  const loginForm = document.getElementById('login-form');
  const registerForm = document.getElementById('register-form');

  if (!db.ready) {
    configError.textContent = db.error;
    configError.hidden = false;
    loginForm.querySelector('button[type="submit"]').disabled = true;
    registerForm.querySelector('button[type="submit"]').disabled = true;
  } else {
    db.client.auth.getSession().then(({ data, error }) => {
      if (error) message.textContent = error.message;
      else if (data.session) location.replace('dashboard.html');
    }).catch(error => { message.textContent = error.message; });
  }

  document.querySelectorAll('[data-auth-tab]').forEach(button => {
    button.addEventListener('click', () => {
      const register = button.dataset.authTab === 'register';
      loginForm.hidden = register;
      registerForm.hidden = !register;
      document.querySelectorAll('[data-auth-tab]').forEach(tab => {
        const selected = tab === button;
        tab.classList.toggle('active', selected);
        tab.setAttribute('aria-selected', String(selected));
      });
      message.textContent = '';
    });
  });

  loginForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (!db.ready) return;
    const button = loginForm.querySelector('button[type="submit"]');
    button.disabled = true;
    message.textContent = 'Memeriksa akun…';
    const values = new FormData(loginForm);
    try {
      const { error } = await db.client.auth.signInWithPassword({
        email: String(values.get('email')).trim(),
        password: String(values.get('password'))
      });
      if (error) throw error;
      location.replace('dashboard.html');
    } catch (error) {
      message.textContent = error.message || 'Tidak dapat masuk. Periksa email dan password.';
      button.disabled = false;
    }
  });

  registerForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (!db.ready) return;
    const button = registerForm.querySelector('button[type="submit"]');
    button.disabled = true;
    message.textContent = 'Membuat akun penjual…';
    const values = new FormData(registerForm);
    try {
      const { data, error } = await db.client.auth.signUp({
        email: String(values.get('email')).trim(),
        password: String(values.get('password')),
        options: {
          data: { seller_name: String(values.get('seller_name')).trim() },
          emailRedirectTo: new URL('seller.html', location.href).href
        }
      });
      if (error) throw error;
      if (data.session) {
        location.replace('dashboard.html');
        return;
      }
      message.textContent = 'Akun dibuat. Periksa email untuk konfirmasi, lalu masuk ke akun penjual.';
      registerForm.reset();
    } catch (error) {
      message.textContent = error.message || 'Akun tidak dapat dibuat.';
    } finally {
      button.disabled = false;
    }
  });
})();
