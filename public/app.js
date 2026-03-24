const csvFileInput = document.getElementById('csvFile');
const parseBtn = document.getElementById('parseBtn');
const invoiceList = document.getElementById('invoiceList');
const statusEl = document.getElementById('status');
const taxRateEl = document.getElementById('taxRate');
const invoicePrefixEl = document.getElementById('invoicePrefix');
const defaultServiceNameEl = document.getElementById('defaultServiceName');
const currencyEl = document.getElementById('currency');
const previewDialog = document.getElementById('previewDialog');
const previewContent = document.getElementById('previewContent');
const closePreviewBtn = document.getElementById('closePreviewBtn');
const printBtn = document.getElementById('printBtn');

let invoices = [];
let previewHtml = '';

function setStatus(message, type = '') {
  statusEl.textContent = message;
  statusEl.className = `status ${type}`.trim();
}

function normalizeKey(value) {
  return String(value || '').trim().toLowerCase();
}

function money(amount, currency = 'USD') {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
  }).format(Number(amount || 0));
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function buildInvoiceFromRow(row, index) {
  const taxRate = Number(taxRateEl.value || 0);
  const defaultServiceName = defaultServiceNameEl.value.trim() || 'Service Visit';
  const currency = currencyEl.value;
  const headerMap = Object.fromEntries(Object.keys(row).map((k) => [normalizeKey(k), k]));
  const itemPriceKey = headerMap['item price'];
  const clientNameKey = headerMap['client name'];
  const clientEmailKey = headerMap['client email'];
  const clientAddressKey = headerMap['client address'];
  const serviceKey = headerMap['service'] || headerMap['service name'];

  const itemPrice = Number(String(row[itemPriceKey] || '0').replace(/[^0-9.-]/g, ''));
  const clientName = String(row[clientNameKey] || '').trim();
  const clientEmail = String(row[clientEmailKey] || '').trim();
  const clientAddress = String(row[clientAddressKey] || '').trim();
  const serviceName = String(row[serviceKey] || '').trim() || defaultServiceName;

  const lineItems = Object.keys(row)
    .filter((key) => normalizeKey(key).includes('visit date'))
    .map((key) => String(row[key] || '').trim())
    .filter((value) => value && normalizeKey(value) !== 'skip')
    .map((dateValue) => ({
      serviceDate: dateValue,
      description: serviceName,
      amount: itemPrice,
    }));

  if (!clientName || !clientEmail || !itemPrice || lineItems.length === 0) {
    return null;
  }

  const subtotal = lineItems.reduce((sum, item) => sum + Number(item.amount), 0);
  const taxAmount = subtotal * (taxRate / 100);
  const total = subtotal + taxAmount;
  const invoiceNumber = `${invoicePrefixEl.value.trim() || 'INV'}-${String(index + 1).padStart(4, '0')}`;

  return {
    invoiceNumber,
    clientName,
    clientEmail,
    clientAddress,
    currency,
    serviceName,
    lineItems,
    subtotal,
    taxRate,
    taxAmount,
    total,
  };
}

function buildPreviewHtml(invoice) {
  const rows = invoice.lineItems.map((item) => `
    <tr>
      <td>${escapeHtml(item.serviceDate)}</td>
      <td>${escapeHtml(item.description)}</td>
      <td>${money(item.amount, invoice.currency)}</td>
    </tr>
  `).join('');

  return `
    <div class="preview-sheet">
      <h1>Invoice ${escapeHtml(invoice.invoiceNumber)}</h1>
      <p><strong>Client:</strong> ${escapeHtml(invoice.clientName)}</p>
      <p><strong>Email:</strong> ${escapeHtml(invoice.clientEmail)}</p>
      <p><strong>Address:</strong> ${escapeHtml(invoice.clientAddress || 'Not provided')}</p>
      <table>
        <thead>
          <tr>
            <th>Service Date</th>
            <th>Description</th>
            <th>Amount</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
      <div class="totals">
        <p><strong>Subtotal:</strong> ${money(invoice.subtotal, invoice.currency)}</p>
        <p><strong>Tax:</strong> ${money(invoice.taxAmount, invoice.currency)}</p>
        <p><strong>Total:</strong> ${money(invoice.total, invoice.currency)}</p>
      </div>
    </div>
  `;
}

function renderInvoices() {
  invoiceList.innerHTML = '';

  if (!invoices.length) {
    setStatus('No invoices could be generated from that CSV. Check your column names and values.', 'error');
    return;
  }

  const template = document.getElementById('invoiceTemplate');

  invoices.forEach((invoice) => {
    const node = template.content.cloneNode(true);
    node.querySelector('.client-name').textContent = `${invoice.clientName} — ${invoice.invoiceNumber}`;
    node.querySelector('.client-meta').textContent = invoice.clientEmail;
    node.querySelector('.client-address').textContent = invoice.clientAddress || 'No address provided';
    node.querySelector('.totals-box').innerHTML = `
      <div><strong>Subtotal:</strong> ${money(invoice.subtotal, invoice.currency)}</div>
      <div><strong>Tax:</strong> ${money(invoice.taxAmount, invoice.currency)}</div>
      <div><strong>Total:</strong> ${money(invoice.total, invoice.currency)}</div>
    `;

    const linesEl = node.querySelector('.invoice-lines');
    invoice.lineItems.forEach((item) => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${escapeHtml(item.serviceDate)}</td>
        <td>${escapeHtml(item.description)}</td>
        <td>${money(item.amount, invoice.currency)}</td>
      `;
      linesEl.appendChild(tr);
    });

    const responseBox = node.querySelector('.response-box');

    node.querySelector('.preview-btn').addEventListener('click', () => {
      previewHtml = buildPreviewHtml(invoice);
      previewContent.innerHTML = previewHtml;
      previewDialog.showModal();
    });

    node.querySelector('.checkout-btn').addEventListener('click', async () => {
      responseBox.textContent = 'Creating Stripe checkout link...';
      try {
        const result = await fetch('/api/create-checkout-session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ invoice }),
        });
        const data = await result.json();
        if (!result.ok) throw new Error(data.error || 'Unable to create checkout link.');
        responseBox.innerHTML = `Checkout link ready: <a href="${data.url}" target="_blank" rel="noopener">Open payment page</a>`;
      } catch (error) {
        responseBox.textContent = error.message;
      }
    });

    node.querySelector('.email-btn').addEventListener('click', async () => {
      responseBox.textContent = 'Creating checkout page and emailing invoice...';
      try {
        const result = await fetch('/api/send-invoice', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ invoice }),
        });
        const data = await result.json();
        if (!result.ok) throw new Error(data.error || 'Unable to send invoice.');
        responseBox.innerHTML = `Invoice emailed successfully. Payment link: <a href="${data.checkoutUrl}" target="_blank" rel="noopener">Open checkout</a>`;
      } catch (error) {
        responseBox.textContent = error.message;
      }
    });

    invoiceList.appendChild(node);
  });

  setStatus(`Generated ${invoices.length} invoice(s).`, 'success');
}

parseBtn.addEventListener('click', () => {
  const file = csvFileInput.files[0];
  if (!file) {
    setStatus('Choose a CSV file first.', 'error');
    return;
  }

  setStatus('Reading CSV file...');
  Papa.parse(file, {
    header: true,
    skipEmptyLines: true,
    complete: (results) => {
      invoices = results.data
        .map((row, index) => buildInvoiceFromRow(row, index))
        .filter(Boolean);
      renderInvoices();
    },
    error: (error) => {
      setStatus(error.message || 'Unable to read CSV file.', 'error');
    },
  });
});

closePreviewBtn.addEventListener('click', () => previewDialog.close());
printBtn.addEventListener('click', () => {
  const popup = window.open('', '_blank');
  popup.document.write(`
    <html>
      <head>
        <title>Invoice Preview</title>
        <style>
          body { font-family: Arial, sans-serif; padding: 30px; }
          table { width: 100%; border-collapse: collapse; }
          th, td { border-bottom: 1px solid #ddd; padding: 10px; text-align: left; }
          th:last-child, td:last-child { text-align: right; }
        </style>
      </head>
      <body>${previewHtml}</body>
    </html>
  `);
  popup.document.close();
  popup.focus();
  popup.print();
});
