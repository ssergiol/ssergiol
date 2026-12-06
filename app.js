// ============================================================
// CONFIGURACIÓN SUPABASE
// ============================================================
const SUPABASE_URL = 'https://acuixtombyqoebgsfljl.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_QOk7VDgfKBAPAEBAQSFETA_EPOs_9TI';

const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// ============================================================
// ESTADO GLOBAL DE LA APLICACIÓN
// ============================================================
const state = {
  user: null,
  perfil: null,
  productos: [],
  categorias: [],
  proveedores: [],
  cajas: [],
  turnoActivo: null,
  carrito: [],
  compraItems: [],
  selectedCategory: 'all',
  config: {
    storeName: localStorage.getItem('pos_store_name') || 'Abarrotes POS',
    primaryColor: localStorage.getItem('pos_primary_color') || '#2563eb',
    ticketMsg: localStorage.getItem('pos_ticket_msg') || '¡Gracias por su compra!',
    theme: localStorage.getItem('pos_theme') || 'light'
  }
};

// ============================================================
// INICIALIZACIÓN Y PERSONALIZACIÓN
// ============================================================
document.addEventListener('DOMContentLoaded', async () => {
  lucide.createIcons();
  applyCustomConfig();
  setupEventListeners();

  // Verificar sesión activa
  const { data: { session } } = await supabaseClient.auth.getSession();
  if (session) {
    await initAppSession(session.user);
  }
});

function applyCustomConfig() {
  document.documentElement.style.setProperty('--primary', state.config.primaryColor);
  document.documentElement.setAttribute('data-theme', state.config.theme);
  document.getElementById('login-store-name').textContent = state.config.storeName;
  document.getElementById('sidebar-store-name').textContent = state.config.storeName;
  document.getElementById('custom-store-name').value = state.config.storeName;
  document.getElementById('custom-primary-color').value = state.config.primaryColor;
  document.getElementById('custom-ticket-msg').value = state.config.ticketMsg;
}

function showToast(msg, type = 'info') {
  const container = document.getElementById('toast-container');
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = msg;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 3500);
}

// ============================================================
// AUTENTICACIÓN Y CARGA INICIAL
// ============================================================
async function initAppSession(user) {
  state.user = user;
  document.getElementById('login-screen').classList.add('hidden');
  document.getElementById('app-container').classList.remove('hidden');

  // Obtener perfil
  const { data: perfil } = await supabaseClient
    .from('perfiles')
    .select('*')
    .eq('id', user.id)
    .single();

  state.perfil = perfil || { nombre: user.email, rol: 'cajero' };
  document.getElementById('user-name-display').textContent =
    `${state.perfil.nombre || user.email} (${state.perfil.rol})`;

  await Promise.all([
    loadCategorias(),
    loadProductos(),
    loadProveedores(),
    loadCajasYTurno()
  ]);
}

async function loadCategorias() {
  const { data } = await supabaseClient
    .from('categorias')
    .select('*')
    .eq('activo', true)
    .order('nombre');

  state.categorias = data || [];
  renderCategoriasPOS();

  // Llenar select de nuevo producto
  const sel = document.getElementById('prod-categoria');
  sel.innerHTML = state.categorias.map(c => `<option value="${c.id}">${c.nombre}</option>`).join('');
}

async function loadProductos() {
  const { data, error } = await supabaseClient
    .from('productos')
    .select('*, categorias(nombre)')
    .eq('activo', true)
    .order('nombre');

  if (error) return showToast('Error cargando productos', 'error');
  state.productos = data || [];
  renderProductosPOS();
  renderInventarioTable();

  // Llenar select de compras
  const compraSel = document.getElementById('compra-producto-select');
  compraSel.innerHTML = state.productos
    .map(p => `<option value="${p.id}">${p.sku} - ${p.nombre}</option>`)
    .join('');
}

async function loadProveedores() {
  const { data } = await supabaseClient.from('proveedores').select('*').eq('activo', true);
  state.proveedores = data || [];
  const sel = document.getElementById('compra-proveedor');
  sel.innerHTML = `<option value="">-- Proveedor General --</option>` +
    state.proveedores.map(p => `<option value="${p.id}">${p.nombre}</option>`).join('');
}

async function loadCajasYTurno() {
  const { data: cajas } = await supabaseClient.from('cajas').select('*').eq('activa', true);
  state.cajas = cajas || [];

  const { data: turnos } = await supabaseClient
    .from('turnos_caja')
    .select('*, cajas(nombre)')
    .eq('estado', 'abierto')
    .limit(1);

  state.turnoActivo = turnos && turnos.length > 0 ? turnos[0] : null;
  updateTurnoUI();
}

function updateTurnoUI() {
  const badge = document.getElementById('turno-badge');
  const btnCheckout = document.getElementById('btn-checkout');

  if (state.turnoActivo) {
    badge.className = 'badge badge-success';
    badge.textContent = `Turno Abierto: ${state.turnoActivo.cajas?.nombre || 'Caja 1'}`;
    btnCheckout.disabled = state.carrito.length === 0;
  } else {
    badge.className = 'badge badge-danger';
    badge.textContent = 'Caja Cerrada (Abre turno para cobrar)';
    btnCheckout.disabled = true;
  }
  renderCajaView();
}

// ============================================================
// PUNTO DE VENTA (POS) & CARRITO
// ============================================================
function renderCategoriasPOS() {
  const container = document.getElementById('pos-categories');
  container.innerHTML = `<button class="cat-chip ${state.selectedCategory === 'all' ? 'active' : ''}" data-cat="all">Todos</button>` +
    state.categorias.map(c => `
      <button class="cat-chip ${state.selectedCategory == c.id ? 'active' : ''}" data-cat="${c.id}">
        ${c.nombre}
      </button>
    `).join('');
}

function renderProductosPOS() {
  const search = document.getElementById('pos-search').value.toLowerCase().trim();
  const grid = document.getElementById('pos-products-grid');

  const filtered = state.productos.filter(p => {
    const matchCat = state.selectedCategory === 'all' || p.categoria_id == state.selectedCategory;
    const matchText = p.nombre.toLowerCase().includes(search) ||
      p.sku.toLowerCase().includes(search) ||
      (p.codigo_barras && p.codigo_barras.includes(search));
    return matchCat && matchText;
  });

  grid.innerHTML = filtered.map(p => {
    const isLow = p.stock <= p.stock_minimo;
    const out = p.stock <= 0;
    return `
      <div class="product-card ${out ? 'out-of-stock' : ''}" onclick="addToCart('${p.id}')">
        <div>
          <span class="prod-sku">${p.sku}</span>
          <div class="prod-name">${p.nombre}</div>
        </div>
        <div class="prod-meta">
          <span class="prod-price">$${Number(p.precio).toFixed(2)}</span>
          <span class="prod-stock ${isLow ? 'low' : ''}">${p.stock} ${p.unidad}</span>
        </div>
      </div>
    `;
  }).join('');
}

window.addToCart = function(productId) {
  const prod = state.productos.find(p => p.id === productId);
  if (!prod || prod.stock <= 0) return showToast('Sin stock disponible', 'error');

  const existing = state.carrito.find(item => item.producto_id === productId);
  if (existing) {
    if (existing.cantidad + 1 > prod.stock) {
      return showToast(`Stock máximo alcanzado (${prod.stock})`, 'error');
    }
    existing.cantidad += 1;
  } else {
    state.carrito.push({
      producto_id: prod.id,
      nombre: prod.nombre,
      precio_unitario: Number(prod.precio),
      cantidad: 1,
      descuento: 0,
      max_stock: Number(prod.stock)
    });
  }
  renderCart();
};

window.updateCartQty = function(index, delta) {
  const item = state.carrito[index];
  const newQty = item.cantidad + delta;
  if (newQty <= 0) {
    state.carrito.splice(index, 1);
  } else if (newQty > item.max_stock) {
    return showToast('Stock insuficiente', 'error');
  } else {
    item.cantidad = newQty;
  }
  renderCart();
};

function renderCart() {
  const container = document.getElementById('cart-items-container');
  if (state.carrito.length === 0) {
    container.innerHTML = `<div class="empty-state"><p>Ticket vacío</p></div>`;
  } else {
    container.innerHTML = state.carrito.map((item, idx) => `
      <div class="cart-item">
        <div class="cart-item-info">
          <div class="cart-item-title">${item.nombre}</div>
          <div class="cart-item-price">$${item.precio_unitario.toFixed(2)} x ${item.cantidad} = <strong>$${(item.precio_unitario * item.cantidad).toFixed(2)}</strong></div>
        </div>
        <div class="qty-controls">
          <button class="qty-btn" onclick="updateCartQty(${idx}, -1)">-</button>
          <span>${item.cantidad}</span>
          <button class="qty-btn" onclick="updateCartQty(${idx}, 1)">+</button>
        </div>
      </div>
    `).join('');
  }
  calculateTotals();
}

function calculateTotals() {
  const subtotal = state.carrito.reduce((acc, i) => acc + (i.precio_unitario * i.cantidad), 0);
  const discount = parseFloat(document.getElementById('cart-discount').value) || 0;
  const total = Math.max(subtotal - discount, 0);
  const received = parseFloat(document.getElementById('payment-received').value) || 0;
  const change = Math.max(received - total, 0);

  document.getElementById('cart-subtotal').textContent = `$${subtotal.toFixed(2)}`;
  document.getElementById('cart-total').textContent = `$${total.toFixed(2)}`;
  document.getElementById('payment-change').textContent = `$${change.toFixed(2)}`;

  document.getElementById('btn-checkout').disabled = !(state.turnoActivo && state.carrito.length > 0);
}

// ============================================================
// PROCESAR VENTA (LLAMADA A RPC procesar_venta)
// ============================================================
async function procesarVenta() {
  if (!state.turnoActivo) return showToast('Debes abrir un turno de caja primero', 'error');
  if (state.carrito.length === 0) return;

  const metodo = document.getElementById('payment-method').value;
  const discount = parseFloat(document.getElementById('cart-discount').value) || 0;
  const subtotal = state.carrito.reduce((acc, i) => acc + (i.precio_unitario * i.cantidad), 0);
  const total = Math.max(subtotal - discount, 0);
  const received = parseFloat(document.getElementById('payment-received').value) || (metodo !== 'efectivo' ? total : 0);

  if (metodo === 'efectivo' && received < total) {
    return showToast('El efectivo recibido es menor al total', 'error');
  }

  const itemsPayload = state.carrito.map(i => ({
    producto_id: i.producto_id,
    cantidad: i.cantidad,
    precio_unitario: i.precio_unitario,
    descuento: i.descuento
  }));

  const btn = document.getElementById('btn-checkout');
  btn.disabled = true;
  btn.textContent = 'Procesando...';

  const { data: ventaId, error } = await supabaseClient.rpc('procesar_venta', {
    p_turno_id: state.turnoActivo.id,
    p_items: itemsPayload,
    p_metodo_pago: metodo,
    p_recibido: received,
    p_descuento: discount,
    p_notas: null
  });

  btn.innerHTML = `<i data-lucide="check-circle"></i> Cobrar Venta (F2)`;
  lucide.createIcons();

  if (error) {
    btn.disabled = false;
    return showToast(error.message, 'error');
  }

  showToast(`¡Venta registrada con éxito! Cambio: $${Math.max(received - total, 0).toFixed(2)}`, 'success');
  state.carrito = [];
  document.getElementById('cart-discount').value = 0;
  document.getElementById('payment-received').value = '';
  renderCart();
  await loadProductos();
}

// ============================================================
// INVENTARIO Y AJUSTES (RPC ajustar_inventario)
// ============================================================
function renderInventarioTable() {
  const search = document.getElementById('inv-search').value.toLowerCase();
  const onlyLow = document.getElementById('filter-low-stock').checked;
  const tbody = document.getElementById('inventario-tbody');

  const filtered = state.productos.filter(p => {
    const matchText = p.nombre.toLowerCase().includes(search) || p.sku.toLowerCase().includes(search);
    const matchLow = !onlyLow || p.stock <= p.stock_minimo;
    return matchText && matchLow;
  });

  tbody.innerHTML = filtered.map(p => `
    <tr>
      <td><strong>${p.sku}</strong></td>
      <td>${p.nombre}</td>
      <td>${p.categorias?.nombre || '-'}</td>
      <td>$${Number(p.costo).toFixed(2)}</td>
      <td>$${Number(p.precio).toFixed(2)}</td>
      <td>
        <span class="badge ${p.stock <= p.stock_minimo ? 'badge-danger' : 'badge-success'}">
          ${p.stock} ${p.unidad}
        </span>
      </td>
      <td>
        <button class="btn btn-secondary" onclick="openAjusteModal('${p.id}', '${p.nombre}')">Ajustar Stock</button>
      </td>
    </tr>
  `).join('');
}

window.openAjusteModal = function(id, nombre) {
  document.getElementById('ajuste-prod-id').value = id;
  document.getElementById('ajuste-prod-title').textContent = `Ajustar: ${nombre}`;
  document.getElementById('ajuste-cantidad').value = '';
  document.getElementById('ajuste-motivo').value = '';
  document.getElementById('modal-ajuste').classList.remove('hidden');
};

async function confirmarAjusteInventario() {
  const id = document.getElementById('ajuste-prod-id').value;
  const tipo = document.getElementById('ajuste-tipo').value;
  let cantidad = parseFloat(document.getElementById('ajuste-cantidad').value);
  const motivo = document.getElementById('ajuste-motivo').value;

  if (!cantidad || cantidad === 0) return showToast('Ingresa una cantidad válida', 'error');
  if ((tipo === 'salida' || tipo === 'merma') && cantidad > 0) cantidad = -cantidad;

  const { error } = await supabaseClient.rpc('ajustar_inventario', {
    p_producto_id: id,
    p_cantidad: cantidad,
    p_tipo: tipo,
    p_motivo: motivo
  });

  if (error) return showToast(error.message, 'error');

  showToast('Inventario actualizado', 'success');
  document.getElementById('modal-ajuste').classList.add('hidden');
  await loadProductos();
}

// ============================================================
// COMPRAS (RPC registrar_compra)
// ============================================================
function renderCompraItems() {
  const tbody = document.getElementById('compra-items-tbody');
  let total = 0;

  tbody.innerHTML = state.compraItems.map((item, idx) => {
    const sub = item.cantidad * item.costo_unitario;
    total += sub;
    return `
      <tr>
        <td>${item.nombre}</td>
        <td>${item.cantidad}</td>
        <td>$${item.costo_unitario.toFixed(2)}</td>
        <td>$${sub.toFixed(2)}</td>
        <td><button class="btn-text text-danger" onclick="removeCompraItem(${idx})">Quitar</button></td>
      </tr>
    `;
  }).join('');

  document.getElementById('compra-total').textContent = `$${total.toFixed(2)}`;
}

window.removeCompraItem = function(idx) {
  state.compraItems.splice(idx, 1);
  renderCompraItems();
};

async function guardarCompra() {
  if (state.compraItems.length === 0) return showToast('Agrega al menos un producto', 'error');

  const provId = document.getElementById('compra-proveedor').value || null;
  const ref = document.getElementById('compra-referencia').value || null;
  const notas = document.getElementById('compra-notas').value || null;

  const payload = state.compraItems.map(i => ({
    producto_id: i.producto_id,
    cantidad: i.cantidad,
    costo_unitario: i.costo_unitario
  }));

  const { error } = await supabaseClient.rpc('registrar_compra', {
    p_proveedor_id: provId,
    p_items: payload,
    p_referencia: ref,
    p_notas: notas
  });

  if (error) return showToast(error.message, 'error');

  showToast('Compra registrada y stock sumado', 'success');
  state.compraItems = [];
  renderCompraItems();
  await loadProductos();
}

// ============================================================
// HISTORIAL DE VENTAS Y CONTROL DE CAJA
// ============================================================
async function loadHistorialVentas() {
  const { data } = await supabaseClient
    .from('ventas')
    .select('*')
    .order('fecha', { ascending: false })
    .limit(50);

  const tbody = document.getElementById('ventas-tbody');
  tbody.innerHTML = (data || []).map(v => `
    <tr>
      <td><strong>#${v.folio}</strong></td>
      <td>${new Date(v.fecha).toLocaleString()}</td>
      <td style="text-transform:capitalize">${v.metodo_pago}</td>
      <td>$${Number(v.subtotal).toFixed(2)}</td>
      <td>$${Number(v.descuento).toFixed(2)}</td>
      <td><strong>$${Number(v.total).toFixed(2)}</strong></td>
      <td><span class="badge badge-success">${v.estado}</span></td>
    </tr>
  `).join('');
}

function renderCajaView() {
  const card = document.getElementById('caja-status-card');
  if (state.turnoActivo) {
    card.innerHTML = `
      <h3>Turno de Caja Activo</h3>
      <p class="subtitle">Caja: ${state.turnoActivo.cajas?.nombre || 'Caja 1'} | Apertura: ${new Date(state.turnoActivo.apertura).toLocaleString()}</p>
      <p style="margin: 1rem 0;">Efectivo inicial: <strong>$${Number(state.turnoActivo.efectivo_inicial).toFixed(2)}</strong></p>
      <div class="form-group">
        <label>Efectivo Contado al Cierre ($)</label>
        <input type="number" id="cierre-efectivo-contado" step="0.50" placeholder="0.00" />
      </div>
      <button class="btn btn-danger" onclick="cerrarTurnoCaja()">Cerrar Turno de Caja</button>
    `;
  } else {
    const cajaOptions = state.cajas.map(c => `<option value="${c.id}">${c.nombre}</option>`).join('');
    card.innerHTML = `
      <h3>Abrir Turno de Caja</h3>
      <p class="subtitle">Debes abrir un turno para poder registrar ventas en el POS.</p>
      <div class="form-group">
        <label>Seleccionar Caja</label>
        <select id="apertura-caja-id">${cajaOptions}</select>
      </div>
      <div class="form-group">
        <label>Efectivo Inicial en Gaveta ($)</label>
        <input type="number" id="apertura-efectivo" value="500" step="0.50" />
      </div>
      <button class="btn btn-primary" onclick="abrirTurnoCaja()">Abrir Turno</button>
    `;
  }
}

window.abrirTurnoCaja = async function() {
  const caja