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
  const cajaId = document.getElementById('apertura-caja-id').value;

  const efectivo = Number(
    document.getElementById('apertura-efectivo').value
  );

  if (!cajaId) {
    return showToast('Selecciona una caja', 'error');
  }

  if (!state.user || !state.user.id) {
    return showToast('No hay un usuario autenticado', 'error');
  }

  if (
    document.getElementById('apertura-efectivo').value.trim() === '' ||
    !Number.isFinite(efectivo) ||
    efectivo < 0
  ) {
    return showToast('Ingresa un efectivo inicial válido', 'error');
  }

  const btn = document.querySelector('#caja-status-card button');

  if (btn) btn.disabled = true;

  try {
    const { data, error } = await supabaseClient
      .from('turnos_caja')
      .insert({
        caja_id: cajaId,
        cajero_id: state.user.id,
        efectivo_inicial: efectivo,
        estado: 'abierto'
      })
      .select('*, cajas(nombre)')
      .single();

    if (error) {
      console.error('Error abriendo caja:', error);
      showToast(error.message, 'error');

      if (btn) btn.disabled = false;
      return;
    }

    state.turnoActivo = data;

    updateTurnoUI();

    showToast('¡Caja abierta correctamente!', 'success');

  } catch (err) {
    console.error(err);
    showToast('Error inesperado al abrir caja', 'error');

    if (btn) btn.disabled = false;
  }
};

 

window.cerrarTurnoCaja = async function() {
  if (!state.turnoActivo) {
    return showToast('No hay un turno abierto', 'error');
  }

  const input = document.getElementById(
    'cierre-efectivo-contado'
  );

  const efectivoContado = Number(input.value);

  if (
    input.value.trim() === '' ||
    !Number.isFinite(efectivoContado) ||
    efectivoContado < 0
  ) {
    return showToast('Ingresa un efectivo válido', 'error');
  }

  const btn = document.querySelector(
    '#caja-status-card button'
  );

  if (btn) btn.disabled = true;

  try {
    const { data, error } = await supabaseClient.rpc(
      'cerrar_turno_caja',
      {
        p_turno_id: state.turnoActivo.id,
        p_efectivo_contado: efectivoContado
      }
    );

    if (error) throw error;

    const d = data;

    alert(
      'RESUMEN DE CIERRE DE CAJA\n\n' +
      'Efectivo inicial: $' +
      Number(d.efectivo_inicial).toFixed(2) + '\n' +
      'Ventas efectivo: $' +
      Number(d.ventas_efectivo).toFixed(2) + '\n' +
      'Entradas: $' +
      Number(d.entradas).toFixed(2) + '\n' +
      'Retiros: $' +
      Number(d.retiros).toFixed(2) + '\n\n' +
      'Esperado: $' +
      Number(d.efectivo_esperado).toFixed(2) + '\n' +
      'Contado: $' +
      Number(d.efectivo_contado).toFixed(2) + '\n' +
      'Diferencia: $' +
      Number(d.diferencia).toFixed(2)
    );

    state.turnoActivo = null;
    updateTurnoUI();

    await loadCajasYTurno();
    await loadHistorialCajas();

    showToast(
      'Cierre registrado correctamente',
      'success'
    );

  } catch (error) {
    console.error('Error al cerrar caja:', error);
    showToast(error.message, 'error');

    if (btn) btn.disabled = false;
  }
};


// ===========================================================
// EVENTOS DE LA APLICACIÓN
// ============================================================

function setupEventListeners() {

  // LOGIN
  document.getElementById('login-form')
    .addEventListener('submit', async (e) => {
      e.preventDefault();

      const email = document.getElementById('login-email').value.trim();
      const password = document.getElementById('login-password').value;
      const btn = document.getElementById('btn-login');

      btn.disabled = true;

      const { data, error } = await supabaseClient.auth.signInWithPassword({
        email,
        password
      });

      btn.disabled = false;

      if (error) {
        return showToast(error.message, 'error');
      }

      await initAppSession(data.user);
    });

  // CERRAR SESIÓN
  document.getElementById('btn-logout')
    .addEventListener('click', async () => {
      const { error } = await supabaseClient.auth.signOut();

      if (error) return showToast(error.message, 'error');

      location.reload();
    });

  // NAVEGACIÓN
  document.querySelectorAll('.nav-item[data-view]')
    .forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.nav-item[data-view]')
          .forEach(b => b.classList.remove('active'));

        document.querySelectorAll('.view-section')
          .forEach(v => v.classList.remove('active'));

        btn.classList.add('active');

        const view = btn.dataset.view;

        document.getElementById(`view-${view}`)
          .classList.add('active');

        const titles = {
          pos: 'Punto de Venta',
          inventario: 'Inventario',
          compras: 'Compras',
          ventas: 'Historial de Ventas',
          caja: 'Control de Caja'
        };

        document.getElementById('view-title').textContent =
          titles[view] || 'Abarrotes POS';

        if (view === 'ventas') loadHistorialVentas();
        if (view === 'caja') {
  loadHistorialMovimientosCaja();
  loadHistorialCajas();
}
      });
    });

  // CATEGORÍAS
  document.getElementById('pos-categories')
    .addEventListener('click', (e) => {
      const btn = e.target.closest('[data-cat]');
      if (!btn) return;

      state.selectedCategory = btn.dataset.cat;
      renderCategoriasPOS();
      renderProductosPOS();
    });

  // BUSCADOR POS
  document.getElementById('pos-search')
    .addEventListener('input', renderProductosPOS);

  // BUSCADOR INVENTARIO
  document.getElementById('inv-search')
    .addEventListener('input', renderInventarioTable);

  document.getElementById('filter-low-stock')
    .addEventListener('change', renderInventarioTable);

  // CARRITO
  document.getElementById('btn-clear-cart')
    .addEventListener('click', () => {
      state.carrito = [];
      renderCart();
    });

  document.getElementById('cart-discount')
    .addEventListener('input', calculateTotals);

  document.getElementById('payment-received')
    .addEventListener('input', calculateTotals);

  document.getElementById('btn-checkout')
    .addEventListener('click', procesarVenta);

  // INVENTARIO
  document.getElementById('btn-new-product')
    .addEventListener('click', () => {
      document.getElementById('modal-producto')
        .classList.remove('hidden');
    });

  document.getElementById('btn-confirm-ajuste')
    .addEventListener('click', confirmarAjusteInventario);

  // COMPRAS
  document.getElementById('btn-add-compra-item')
    .addEventListener('click', () => {
      const id = document.getElementById('compra-producto-select').value;
      const cantidad = Number(document.getElementById('compra-cantidad').value);
      const costo = Number(document.getElementById('compra-costo').value);

      const producto = state.productos.find(p => p.id === id);

      if (!producto || !Number.isFinite(cantidad) ||
          !Number.isFinite(costo) || cantidad <= 0 || costo < 0) {
        return showToast('Verifica producto, cantidad y costo', 'error');
      }

      state.compraItems.push({
        producto_id: id,
        nombre: producto.nombre,
        cantidad,
        costo_unitario: costo
      });

      renderCompraItems();

      document.getElementById('compra-cantidad').value = '';
      document.getElementById('compra-costo').value = '';
    });

  document.getElementById('btn-save-compra')
    .addEventListener('click', guardarCompra);

  // PERSONALIZACIÓN
  document.getElementById('btn-open-settings')
    .addEventListener('click', () => {
      document.getElementById('modal-settings')
        .classList.remove('hidden');
    });

  document.getElementById('btn-save-settings')
    .addEventListener('click', () => {
      const name = document.getElementById('custom-store-name').value.trim();
      const color = document.getElementById('custom-primary-color').value;
      const message = document.getElementById('custom-ticket-msg').value;

      if (!name) return showToast('Ingresa el nombre de la tienda', 'error');

      state.config.storeName = name;
      state.config.primaryColor = color;
      state.config.ticketMsg = message;

      localStorage.setItem('pos_store_name', name);
      localStorage.setItem('pos_primary_color', color);
      localStorage.setItem('pos_ticket_msg', message);

      applyCustomConfig();

      document.getElementById('modal-settings')
        .classList.add('hidden');

      showToast('Configuración guardada', 'success');
    });

  // CAMBIO DE TEMA
  document.getElementById('btn-theme-toggle')
    .addEventListener('click', () => {
      state.config.theme =
        state.config.theme === 'light' ? 'dark' : 'light';

      localStorage.setItem('pos_theme', state.config.theme);
      applyCustomConfig();
    });

  // CERRAR MODALES
  document.querySelectorAll('.close-modal')
    .forEach(btn => {
      btn.addEventListener('click', () => {
        btn.closest('.modal').classList.add('hidden');
      });
    });

  // GUARDAR PRODUCTO
  document.getElementById('btn-save-product')
    .addEventListener('click', guardarNuevoProducto);

    // ATAJO F2
  document.addEventListener('keydown', (e) => {
    if (e.key === 'F2') {
      e.preventDefault();

      if (!document.getElementById('btn-checkout').disabled) {
        procesarVenta();
      }
    }
  });

  // EVENTOS DE AUDITORÍA DE CAJA
  document.getElementById('btn-filtrar-cierres')
    .addEventListener('click', aplicarFiltrosCierres);

  document.getElementById('btn-limpiar-filtros')
    .addEventListener('click', limpiarFiltrosCierres);

} // FIN DE setupEventListeners()


// ============================================================
// REGISTRO DE PRODUCTOS
// ============================================================

window.registrarMovimientoCaja = async function() {
  if (!state.turnoActivo) {
    return showToast('No hay caja abierta', 'error');
  }

  const tipo = document.getElementById(
    'movimiento-tipo'
  ).value;

  const concepto = document.getElementById(
    'movimiento-concepto'
  ).value.trim();

  const montoInput = document.getElementById(
    'movimiento-monto'
  );

  const monto = Number(montoInput.value);

  if (!concepto) {
    return showToast('Ingresa el concepto', 'error');
  }

  if (
    montoInput.value.trim() === '' ||
    !Number.isFinite(monto) ||
    monto <= 0
  ) {
    return showToast('Ingresa un monto válido', 'error');
  }

  const { error } = await supabaseClient.rpc(
    'registrar_movimiento_caja',
    {
      p_turno_id: state.turnoActivo.id,
      p_tipo: tipo,
      p_concepto: concepto,
      p_monto: monto
    }
  );

  if (error) {
    console.error(error);
    return showToast(error.message, 'error');
  }

  montoInput.value = '';
  document.getElementById(
    'movimiento-concepto'
  ).value = '';

  showToast('Movimiento registrado correctamente', 'success');

  await loadHistorialMovimientosCaja();
};

async function loadHistorialMovimientosCaja() {
  const tbody = document.getElementById(
    'movimientos-caja-tbody'
  );

  if (!tbody) return;

  if (!state.turnoActivo) {
    tbody.innerHTML = '';
    return;
  }

  const { data, error } = await supabaseClient
    .from('movimientos_caja')
    .select('*')
    .eq('turno_id', state.turnoActivo.id)
    .order('created_at', { ascending: false });

  if (error) {
    console.error(error);
    return showToast(error.message, 'error');
  }

  tbody.innerHTML = (data || []).map(m => `
    <tr>
      <td>${new Date(m.created_at).toLocaleString()}</td>
      <td>${m.tipo}</td>
      <td>${m.concepto || '-'}</td>
      <td>$${Number(m.monto).toFixed(2)}</td>
    </tr>
  `).join('');
}

// ============================================================
// AUDITORÍA: HISTORIAL GENERAL DE CIERRES
// ============================================================

let historialCierresCaja = [];

function formatoDinero(valor) {
  return Number(valor || 0).toLocaleString('es-MX', {
    style: 'currency',
    currency: 'MXN'
  });
}

function fechaLocalISO(fecha, finalDia = false) {
  const partes = fecha.split('-').map(Number);

  if (partes.length !== 3 || partes.some(n => !n)) {
    return null;
  }

  const [anio, mes, dia] = partes;
  const date = finalDia
    ? new Date(anio, mes - 1, dia, 23, 59, 59, 999)
    : new Date(anio, mes - 1, dia, 0, 0, 0, 0);

  return date.toISOString();
}

function mostrarFecha(fecha) {
  if (!fecha) return '-';

  return new Date(fecha).toLocaleString('es-MX');
}


// ============================================================
// CARGAR TODOS LOS CIERRES Y LOS CAJEROS
// ============================================================


// ============================================================
// AUDITORÍA GENERAL DE CAJA
// ============================================================

// Aquí se almacenan los cierres consultados.
state.historialCierres = [];

// Formato de fecha local YYYY-MM-DD.
function fechaLocalCaja(fecha) {
  const d = new Date(fecha);

  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
}

// Formato de moneda.
function monedaCaja(valor) {
  return Number(valor || 0).toLocaleString('es-MX', {
    style: 'currency',
    currency: 'MXN'
  });
}

// Consultar todos los registros por páginas.
async function consultarTodasLasPaginas(tabla, columnas, filtros) {
  const resultados = [];
  const limite = 500;

  for (let inicio = 0; ; inicio += limite) {
    let consulta = supabaseClient
      .from(tabla)
      .select(columnas);

    consulta = filtros(consulta);

    const { data, error } = await consulta
      .range(inicio, inicio + limite - 1);

    if (error) throw error;

    resultados.push(...(data || []));

    if (!data || data.length < limite) break;
  }

  return resultados;
}

// ============================================================
// CARGAR HISTORIAL COMPLETO
// ============================================================

async function loadHistorialCajas() {

  const tbody = document.getElementById(
    'historial-cierres-tbody'
  );

  if (!tbody) return;

  tbody.innerHTML = `
    <tr>
      <td colspan="11">Cargando historial...</td>
    </tr>
  `;

  try {

    // 1. Consultar todos los turnos cerrados.
    const turnos = await consultarTodasLasPaginas(
      'turnos_caja',
      `
        id,
        cajero_id,
        caja_id,
        apertura,
        cierre,
        efectivo_inicial,
        efectivo_esperado,
        efectivo_contado,
        diferencia,
        estado
      `,
      q => q
        .eq('estado', 'cerrado')
        .order('cierre', { ascending: false })
    );

    // 2. Obtener los perfiles de los cajeros.
    const cajeroIds = [
      ...new Set(turnos.map(t => t.cajero_id).filter(Boolean))
    ];

    let perfiles = [];

    if (cajeroIds.length) {
      const { data, error } = await supabaseClient
        .from('perfiles')
        .select('id,nombre')
        .in('id', cajeroIds);

      if (error) throw error;

      perfiles = data || [];
    }

    const nombresCajeros = {};

    perfiles.forEach(p => {
      nombresCajeros[p.id] = p.nombre || 'Sin nombre';
    });

    // 3. Preparar totales por turno.
    const mapaVentas = {};
    const mapaEntradas = {};
    const mapaRetiros = {};

    turnos.forEach(t => {
      mapaVentas[t.id] = 0;
      mapaEntradas[t.id] = 0;
      mapaRetiros[t.id] = 0;
    });

    // Consultar ventas y movimientos en bloques.
    const idsTurnos = turnos.map(t => t.id);

    for (let i = 0; i < idsTurnos.length; i += 100) {

      const bloque = idsTurnos.slice(i, i + 100);

      // 4. Ventas en efectivo.
      const { data: ventas, error: errorVentas } =
        await supabaseClient
          .from('ventas')
          .select('turno_id,total,metodo_pago')
          .in('turno_id', bloque);

      if (errorVentas) throw errorVentas;

      (ventas || []).forEach(v => {

        if (
          String(v.metodo_pago).toLowerCase() === 'efectivo'
        ) {
          mapaVentas[v.turno_id] += Number(v.total || 0);
        }

      });

      // 5. Entradas y retiros.
      const { data: movimientos, error: errorMovimientos } =
        await supabaseClient
          .from('movimientos_caja')
          .select('turno_id,tipo,monto')
          .in('turno_id', bloque);

      if (errorMovimientos) throw errorMovimientos;

      (movimientos || []).forEach(m => {

        const tipo = String(m.tipo).toLowerCase();
        const monto = Number(m.monto || 0);

        if (tipo === 'entrada') {
          mapaEntradas[m.turno_id] += monto;
        }

        if (
          tipo === 'retiro' ||
          tipo === 'salida' ||
          tipo === 'egreso'
        ) {
          mapaRetiros[m.turno_id] += monto;
        }

      });
    }

    // 6. Construir historial.
    state.historialCierres = turnos.map(t => ({
      ...t,
      cajero_nombre: nombresCajeros[t.cajero_id] || 'Sin nombre',
      ventas_efectivo: mapaVentas[t.id] || 0,
      entradas: mapaEntradas[t.id] || 0,
      retiros: mapaRetiros[t.id] || 0
    }));

    // 7. Llenar selector de cajeros.
    const selector = document.getElementById(
      'filtro-cierre-cajero'
    );

    if (selector) {

      const cajeroSeleccionado = selector.value;

      selector.innerHTML =
        '<option value="">Todos los cajeros</option>' +
        perfiles.map(p => `
          <option value="${p.id}">
            ${p.nombre || 'Sin nombre'}
          </option>
        `).join('');

      selector.value = cajeroSeleccionado;
    }

    // 8. Mostrar resultados.
    renderAuditoriaCajas();

  } catch (error) {

    console.error('Error cargando auditoría:', error);

    tbody.innerHTML = `
      <tr>
        <td colspan="11">
          Error: ${error.message}
        </td>
      </tr>
    `;

    showToast(error.message, 'error');
  }
}

// ============================================================
// APLICAR FILTROS Y MOSTRAR RESUMEN
// ============================================================

function renderAuditoriaCajas() {
    // Verificar que exista el HTML de auditoría.
  const elementosAuditoria = [
    'auditoria-total-cierres',
    'auditoria-correctos',
    'auditoria-faltantes',
    'auditoria-sobrantes',
    'auditoria-ventas',
    'auditoria-entradas',
    'auditoria-retiros',
    'historial-cierres-tbody'
  ];

  const faltantesHTML = elementosAuditoria.filter(
    id => !document.getElementById(id)
  );

  if (faltantesHTML.length > 0) {
    console.error(
      'Faltan elementos HTML de auditoría:',
      faltantesHTML
    );

    return showToast(
      'Faltan elementos HTML del módulo de auditoría',
      'error'
    );
  }

  const desde = document.getElementById(
    'filtro-cierre-desde'
  )?.value || '';

  const hasta = document.getElementById(
    'filtro-cierre-hasta'
  )?.value || '';

  const cajero = document.getElementById(
    'filtro-cierre-cajero'
  )?.value || '';

  const cierres = state.historialCierres.filter(t => {

    const fecha = t.cierre
      ? fechaLocalCaja(t.cierre)
      : '';

    if (desde && fecha < desde) return false;
    if (hasta && fecha > hasta) return false;

    if (cajero && t.cajero_id !== cajero) {
      return false;
    }

    return true;

  });

  // Totales generales.
  let faltantes = 0;
  let sobrantes = 0;
  let correctos = 0;
  let ventas = 0;
  let entradas = 0;
  let retiros = 0;

  cierres.forEach(t => {

    const diferencia = Number(t.diferencia || 0);

    if (diferencia < 0) {
      faltantes += Math.abs(diferencia);
    } else if (diferencia > 0) {
      sobrantes += diferencia;
    } else {
      correctos++;
    }

    ventas += Number(t.ventas_efectivo || 0);
    entradas += Number(t.entradas || 0);
    retiros += Number(t.retiros || 0);

  });

  // Actualizar tarjetas.
  document.getElementById(
    'auditoria-total-cierres'
  ).textContent = cierres.length;

  document.getElementById(
    'auditoria-correctos'
  ).textContent = correctos;

  document.getElementById(
    'auditoria-faltantes'
  ).textContent = monedaCaja(faltantes);

  document.getElementById(
    'auditoria-sobrantes'
  ).textContent = monedaCaja(sobrantes);

  document.getElementById(
    'auditoria-ventas'
  ).textContent = monedaCaja(ventas);

  document.getElementById(
    'auditoria-entradas'
  ).textContent = monedaCaja(entradas);

  document.getElementById(
    'auditoria-retiros'
  ).textContent = monedaCaja(retiros);

  // Actualizar tabla.
  const tbody = document.getElementById(
    'historial-cierres-tbody'
  );

  tbody.innerHTML = cierres.map(t => {

    const diferencia = Number(t.diferencia || 0);

    let estadoDiferencia = 'Correcto';
    let color = '#16a34a';

    if (diferencia < 0) {
      estadoDiferencia = 'Faltante';
      color = '#dc2626';
    }

    if (diferencia > 0) {
      estadoDiferencia = 'Sobrante';
      color = '#16a34a';
    }

    return `
      <tr>

        <td>${t.cajero_nombre}</td>

        <td>
          ${new Date(t.apertura).toLocaleString('es-MX')}
        </td>

        <td>
          ${t.cierre
            ? new Date(t.cierre).toLocaleString('es-MX')
            : '-'}
        </td>

        <td>${monedaCaja(t.efectivo_inicial)}</td>

        <td>${monedaCaja(t.ventas_efectivo)}</td>

        <td>${monedaCaja(t.entradas)}</td>

        <td>${monedaCaja(t.retiros)}</td>

        <td>${monedaCaja(t.efectivo_esperado)}</td>

        <td>${monedaCaja(t.efectivo_contado)}</td>

        <td>
          <strong style="color:${color}">
            ${monedaCaja(diferencia)}
          </strong>
        </td>

        <td>
          <strong style="color:${color}">
            ${estadoDiferencia}
          </strong>
        </td>

      </tr>
    `;

  }).join('');

  if (!cierres.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="11">
          No hay cierres para los filtros seleccionados.
        </td>
      </tr>
    `;
  }

}

// ============================================================
// BOTONES DE FILTROS
// ============================================================

function aplicarFiltrosCierres() {
  renderAuditoriaCajas();
}

function limpiarFiltrosCierres() {

  document.getElementById(
    'filtro-cierre-desde'
  ).value = '';

  document.getElementById(
    'filtro-cierre-hasta'
  ).value = '';

  document.getElementById(
    'filtro-cierre-cajero'
  ).value = '';

  renderAuditoriaCajas();
}


async function guardarNuevoProducto() {
  const producto = {
    sku: document.getElementById('prod-sku').value.trim(),
    codigo_barras: document.getElementById('prod-barcode').value.trim() || null,
    nombre: document.getElementById('prod-nombre').value.trim(),
    categoria_id: document.getElementById('prod-categoria').value || null,
    unidad: document.getElementById('prod-unidad').value,
    costo: Number(document.getElementById('prod-costo').value),
    precio: Number(document.getElementById('prod-precio').value),
    stock: Number(document.getElementById('prod-stock').value),
    stock_minimo: 5,
    activo: true
  };

  if (!producto.sku || !producto.nombre) {
    return showToast('SKU y nombre son obligatorios', 'error');
  }

  if (![producto.costo, producto.precio, producto.stock].every(Number.isFinite) ||
      producto.costo < 0 || producto.precio < 0 || producto.stock < 0) {
    return showToast('Verifica los valores numéricos', 'error');
  }

  const { error } = await supabaseClient
    .from('productos')
    .insert(producto);

  if (error) return showToast(error.message, 'error');

  showToast('Producto registrado correctamente', 'success');

  document.getElementById('modal-producto')
    .classList.add('hidden');

  await loadProductos();
}


// ============================================================
// FIN DE LA APLICACIÓN
// ============================================================
