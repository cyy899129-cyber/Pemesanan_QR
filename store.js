window.CanteenUI = Object.freeze({
  statusLabels: {
    pending: 'Menunggu Konfirmasi',
    confirmed: 'Dikonfirmasi',
    processing: 'Sedang Diproses',
    ready: 'Siap Diantar',
    completed: 'Selesai',
    rejected: 'Ditolak'
  },
  statusFlow: ['pending', 'confirmed', 'processing', 'ready', 'completed'],
  paymentLabels: { cash: 'Tunai', qris: 'QRIS' },
  rupiah(value) {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      maximumFractionDigits: 0
    }).format(Number(value) || 0);
  },
  escape(value) {
    return String(value ?? '').replace(/[&<>"']/g, character => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[character]));
  },
  dateTime(value) {
    return new Intl.DateTimeFormat('id-ID', {
      dateStyle: 'medium',
      timeStyle: 'short'
    }).format(new Date(value));
  },
  date(value) {
    return new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium' }).format(new Date(value));
  }
});
