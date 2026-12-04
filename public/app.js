import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut }
  from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import { getFirestore, collection, doc, setDoc, getDoc, getDocs, addDoc, updateDoc, query, where, orderBy,
  onSnapshot, serverTimestamp, Timestamp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";
import { getStorage, ref, uploadBytes, getDownloadURL } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-storage.js";
import { firebaseConfig } from "./firebase-config.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app), db = getFirestore(app), storage = getStorage(app);

const $ = (s) => document.querySelector(s);
const esc = (t = "") => String(t).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (ts) => ts?.toDate ? ts.toDate().toLocaleString("es-CR") : "—";
const mins = (a, b) => (a?.toDate && b?.toDate) ? Math.round((b.toDate() - a.toDate()) / 60000) : null;
const fmtMin = (m) => m == null ? "—" : m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
const badge = (s) => `<span class="badge b-${s}">${s.replace("_", " ")}</span>`;

let me = null;            // {uid,name,role,department}
let unsubs = [];          // listeners activos
const clearSubs = () => { unsubs.forEach(u => u()); unsubs = []; };

/* ---------------- AUTH ---------------- */
let registering = false;
$("#toggleAuth").onclick = (e) => {
  e.preventDefault(); registering = !registering;
  $("#authTitle").textContent = registering ? "Crear cuenta" : "Iniciar sesión";
  $("#aName").classList.toggle("hidden", !registering);
  $("#aDept").classList.toggle("hidden", !registering);
  $("#toggleAuth").textContent = registering ? "¿Ya tienes cuenta? Inicia sesión" : "¿No tienes cuenta? Regístrate";
};
$("#authForm").onsubmit = async (e) => {
  e.preventDefault(); $("#authMsg").textContent = "";
  const email = $("#aEmail").value, pass = $("#aPass").value;
  try {
    if (registering) {
      const cred = await createUserWithEmailAndPassword(auth, email, pass);
      await setDoc(doc(db, "users", cred.user.uid), {
        name: $("#aName").value || email, email, department: $("#aDept").value || "General",
        role: "user", createdAt: serverTimestamp()
      });
    } else await signInWithEmailAndPassword(auth, email, pass);
  } catch (err) { $("#authMsg").textContent = err.message; }
};
$("#btnLogout").onclick = () => signOut(auth);

onAuthStateChanged(auth, async (u) => {
  clearSubs();
  if (!u) { me = null; $("#authView").classList.remove("hidden"); $("#mainView").classList.add("hidden"); $("#userbox").classList.add("hidden"); return; }
  let snap = await getDoc(doc(db, "users", u.uid));
  for (let i = 0; !snap.exists() && i < 5; i++) { await new Promise(r => setTimeout(r, 400)); snap = await getDoc(doc(db, "users", u.uid)); }
  me = { uid: u.uid, ...snap.data() };
  $("#authView").classList.add("hidden"); $("#mainView").classList.remove("hidden"); $("#userbox").classList.remove("hidden");
  $("#whoami").textContent = `${me.name} (${me.role})`;
  buildTabs();
});

/* ---------------- TABS POR ROL ---------------- */
function buildTabs() {
  const tabs = {
    user: [["mine", "Mis averías", viewMine], ["new", "Reportar avería", viewNew]],
    tech: [["assigned", "Mis asignadas", viewTech]],
    admin: [["queue", "Cola pendiente", viewQueue], ["all", "Todas", viewAll], ["chats", "Chats", viewChats],
            ["users", "Usuarios", viewUsers], ["stats", "Estadísticas", viewStats]]
  }[me.role] || [];
  $("#tabs").innerHTML = tabs.map(([id, l]) => `<button data-id="${id}">${l}</button>`).join("");
  const go = (id) => {
    clearSubs();
    document.querySelectorAll("#tabs button").forEach(b => b.classList.toggle("active", b.dataset.id === id));
    tabs.find(t => t[0] === id)[2]();
  };
  $("#tabs").onclick = (e) => e.target.dataset.id && go(e.target.dataset.id);
  go(tabs[0][0]);
}

/* ---------------- HELPERS DE DATOS ---------------- */
async function uploadImg(file, averiaId) {
  if (!file) return null;
  const r = ref(storage, `incidencias/${averiaId}/${Date.now()}_${file.name}`);
  await uploadBytes(r, file);
  return getDownloadURL(r);
}
const listCards = (arr) => arr.length ? `<div class="grid">${arr.map(a => `
  <div class="item" data-id="${a.id}">
    <b>${esc(a.title)}</b> ${badge(a.status)}
    <div class="muted">${esc(a.department)} · ${a.type} · ${esc(a.category)}</div>
    <div class="muted">${fmt(a.createdAt)}${a.techName ? " · 🔧 " + esc(a.techName) : ""}</div>
    ${me.role === "admin" ? `<div class="muted">👤 ${esc(a.userName)}</div>` : ""}
  </div>`).join("")}</div>` : `<p class="muted">Sin registros.</p>`;

function bindCards(cache) {
  $("#content").querySelectorAll(".item").forEach(el => el.onclick = () => openDetail(cache.find(a => a.id === el.dataset.id)));
}
function watchAverias(q, render) {
  unsubs.push(onSnapshot(q, (s) => {
    const arr = s.docs.map(d => ({ id: d.id, ...d.data() }));
    arr.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
    render(arr);
  }, (err) => $("#content").innerHTML = `<p class="error">${esc(err.message)}</p>`));
}

/* ---------------- USUARIO ---------------- */
function viewMine() {
  $("#content").innerHTML = `<div class="card"><h3>Mis averías</h3><div id="list"></div></div>`;
  watchAverias(query(collection(db, "averias"), where("userId", "==", me.uid)), (arr) => {
    $("#list").innerHTML = listCards(arr);
    $("#list").querySelectorAll(".item").forEach(el => el.onclick = () => openDetail(arr.find(a => a.id === el.dataset.id)));
  });
}
function viewNew() {
  $("#content").innerHTML = `
  <div class="card narrow" style="margin:0 auto">
    <h3>Reportar avería</h3>
    <form id="fNew">
      <input id="nTitle" placeholder="Título breve" required />
      <div class="row">
        <select id="nType"><option value="hardware">Hardware (equipo)</option><option value="software">Software (sistema)</option></select>
        <input id="nCat" placeholder="Clasificación (ej. Impresora, ERP, Red)" required />
      </div>
      <input id="nDept" placeholder="Departamento" value="${esc(me.department || "")}" required />
      <textarea id="nDesc" placeholder="Describe el problema" required></textarea>
      <label class="muted">Foto del daño o del mensaje de error:</label>
      <input id="nImg" type="file" accept="image/*" />
      <button class="btn" type="submit">Enviar reporte</button>
      <p id="nMsg" class="muted"></p>
    </form>
  </div>`;
  $("#fNew").onsubmit = async (e) => {
    e.preventDefault(); $("#nMsg").textContent = "Enviando...";
    try {
      const refDoc = doc(collection(db, "averias"));
      const imageUrl = await uploadImg($("#nImg").files[0], refDoc.id);
      await setDoc(refDoc, {
        userId: me.uid, userName: me.name, title: $("#nTitle").value, type: $("#nType").value,
        category: $("#nCat").value.trim(), department: $("#nDept").value.trim(), description: $("#nDesc").value,
        imageUrl, status: "pendiente", techId: null, techName: null, createdAt: serverTimestamp()
      });
      $("#nMsg").textContent = "✅ Reporte enviado";
      e.target.reset();
    } catch (err) { $("#nMsg").innerHTML = `<span class="error">${esc(err.message)}</span>`; }
  };
}

/* ---------------- TÉCNICO ---------------- */
function viewTech() {
  $("#content").innerHTML = `<div class="card"><h3>Averías asignadas</h3><div id="list"></div></div>`;
  watchAverias(query(collection(db, "averias"), where("techId", "==", me.uid)), (arr) => {
    $("#list").innerHTML = listCards(arr);
    $("#list").querySelectorAll(".item").forEach(el => el.onclick = () => openDetail(arr.find(a => a.id === el.dataset.id)));
  });
}

/* ---------------- ADMIN ---------------- */
let techs = [];
async function loadTechs() {
  const s = await getDocs(query(collection(db, "users"), where("role", "==", "tech")));
  techs = s.docs.map(d => ({ id: d.id, ...d.data() }));
}
async function viewQueue() {
  await loadTechs();
  $("#content").innerHTML = `<div class="card"><h3>Cola de averías pendientes</h3><div id="list"></div></div>`;
  watchAverias(query(collection(db, "averias"), where("status", "==", "pendiente")), (arr) => {
    $("#list").innerHTML = arr.length ? `<div class="tablewrap"><table>
      <tr><th>Avería</th><th>Depto</th><th>Tipo</th><th>Fecha</th><th>Asignar a</th><th></th></tr>
      ${arr.map(a => `<tr>
        <td><a href="#" class="open" data-id="${a.id}">${esc(a.title)}</a></td>
        <td>${esc(a.department)}</td><td>${a.type}</td><td>${fmt(a.createdAt)}</td>
        <td><select id="s_${a.id}">${techs.map(t => `<option value="${t.id}" data-n="${esc(t.name)}">${esc(t.name)}</option>`).join("")}</select></td>
        <td><button class="btn small asg" data-id="${a.id}">Asignar</button></td></tr>`).join("")}
    </table></div>` : `<p class="muted">No hay averías pendientes 🎉</p>`;
    if (!techs.length) $("#list").insertAdjacentHTML("afterbegin", `<p class="error">No hay técnicos. Promuévelos en "Usuarios".</p>`);
    $("#list").querySelectorAll(".open").forEach(l => l.onclick = (e) => { e.preventDefault(); openDetail(arr.find(a => a.id === l.dataset.id)); });
    $("#list").querySelectorAll(".asg").forEach(b => b.onclick = async () => {
      const sel = $(`#s_${b.dataset.id}`);
      if (!sel.value) return;
      await updateDoc(doc(db, "averias", b.dataset.id), {
        techId: sel.value, techName: sel.selectedOptions[0].dataset.n, status: "asignada", assignedAt: serverTimestamp()
      });
    });
  });
}
function viewAll() {
  $("#content").innerHTML = `<div class="card"><h3>Todas las averías</h3><div id="list"></div></div>`;
  watchAverias(query(collection(db, "averias")), (arr) => {
    $("#list").innerHTML = listCards(arr);
    $("#list").querySelectorAll(".item").forEach(el => el.onclick = () => openDetail(arr.find(a => a.id === el.dataset.id)));
  });
}
async function viewUsers() {
  const s = await getDocs(collection(db, "users"));
  const arr = s.docs.map(d => ({ id: d.id, ...d.data() }));
  $("#content").innerHTML = `<div class="card"><h3>Usuarios</h3><div class="tablewrap"><table>
    <tr><th>Nombre</th><th>Correo</th><th>Depto</th><th>Rol</th></tr>
    ${arr.map(u => `<tr><td>${esc(u.name)}</td><td>${esc(u.email)}</td><td>${esc(u.department)}</td>
      <td><select data-id="${u.id}" ${u.id === me.uid ? "disabled" : ""}>
        ${["user", "tech", "admin"].map(r => `<option ${u.role === r ? "selected" : ""}>${r}</option>`).join("")}
      </select></td></tr>`).join("")}</table></div></div>`;
  $("#content").querySelectorAll("select").forEach(sel => sel.onchange = () => updateDoc(doc(db, "users", sel.dataset.id), { role: sel.value }));
}

/* ---------------- CHATS (admin: varios simultáneos) ---------------- */
function viewChats() {
  $("#content").innerHTML = `<div class="card"><h3>Conversaciones con técnicos</h3><div id="list"></div></div>`;
  unsubs.push(onSnapshot(collection(db, "chats"), (s) => {
    const arr = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.updatedAt?.seconds || 0) - (a.updatedAt?.seconds || 0));
    $("#list").innerHTML = arr.length ? `<div class="grid">${arr.map(c => `
      <div class="item" data-id="${c.id}"><b>${esc(c.averiaTitle || c.id)}</b>
      <div class="muted">🔧 ${esc(c.techName || "")}</div>
      <div class="muted">Último: ${esc(c.lastMessage || "")}</div></div>`).join("")}</div>` : `<p class="muted">Sin conversaciones.</p>`;
    $("#list").querySelectorAll(".item").forEach(el => el.onclick = async () => {
      const a = await getDoc(doc(db, "averias", el.dataset.id));
      openDetail({ id: a.id, ...a.data() }, true);
    });
  }));
}
let chatUnsub = null;
function renderChat(averia) {
  const closed = averia.status === "cerrada";
  const box = $("#chatArea");
  box.innerHTML = `<h4>💬 Chat de la avería</h4><div class="chatbox" id="chatMsgs"></div>
    ${closed
      ? `<p class="muted">🔒 Avería cerrada: el chat es solo de consulta.</p>`
      : `<form id="chatForm" class="row" style="margin-top:6px"><input id="chatTxt" placeholder="Escribe un mensaje..." required style="flex:4" />
         <button class="btn" style="flex:1">Enviar</button></form>`}`;
  const msgsRef = collection(db, "chats", averia.id, "messages");
  chatUnsub = onSnapshot(query(msgsRef, orderBy("createdAt")), (s) => {
    $("#chatMsgs").innerHTML = s.docs.length ? s.docs.map(d => { const m = d.data();
      return `<div class="msg ${m.senderId === me.uid ? "me" : ""}"><small class="muted">${esc(m.senderName)} · ${fmt(m.createdAt)}</small><br>${esc(m.text)}</div>`; }).join("")
      : `<p class="muted">Sin mensajes.</p>`;
    $("#chatMsgs").scrollTop = 1e9;
  });
  if (closed) return;
  $("#chatForm").onsubmit = async (e) => {
    e.preventDefault();
    const text = $("#chatTxt").value; $("#chatTxt").value = "";
    try {
      await setDoc(doc(db, "chats", averia.id), {
        averiaId: averia.id, averiaTitle: averia.title, techId: averia.techId, techName: averia.techName,
        lastMessage: text, updatedAt: serverTimestamp()
      }, { merge: true });
      await addDoc(msgsRef, { senderId: me.uid, senderName: me.name, role: me.role, text, createdAt: serverTimestamp() });
    } catch (err) {
      alert("No se pudo enviar el mensaje. Es posible que la avería ya esté cerrada.");
    }
  };
}

/* ---------------- DETALLE (modal) ---------------- */
$("#closeModal").onclick = closeModal;
function closeModal() { $("#modal").classList.add("hidden"); chatUnsub && chatUnsub(); chatUnsub = null; regUnsub && regUnsub(); regUnsub = null; }
let regUnsub = null;

async function openDetail(a, withChat = false) {
  if (!a) return;
  $("#modal").classList.remove("hidden");
  // refrescar datos
  const fresh = await getDoc(doc(db, "averias", a.id)); a = { id: a.id, ...fresh.data() };
  const isTech = me.role === "tech" && a.techId === me.uid;
  const isOwner = me.role === "user" && a.userId === me.uid;

  $("#modalBody").innerHTML = `
    <h3>${esc(a.title)} ${badge(a.status)}</h3>
    <p class="muted">${esc(a.department)} · ${a.type} · ${esc(a.category)} · Reportó: ${esc(a.userName)} · ${fmt(a.createdAt)}</p>
    <p>${esc(a.description)}</p>
    ${a.imageUrl ? `<img class="img-prev" src="${a.imageUrl}" alt="evidencia" />` : ""}
    <p class="muted">Técnico: ${esc(a.techName || "Sin asignar")} · Asignada: ${fmt(a.assignedAt)} · Resuelta: ${fmt(a.resolvedAt)}</p>
    ${a.status === "rechazada" || a.rejectionReason ? `<p class="error">Rechazo: ${esc(a.rejectionReason || "")}</p>` : ""}
    <h4>📋 Seguimiento / observaciones</h4><div id="regs"></div>

    ${isTech && ["asignada", "en_proceso", "rechazada"].includes(a.status) ? `
    <form id="fReg" class="card">
      <textarea id="rTxt" placeholder="Comentario / observación del técnico" required></textarea>
      <input id="rImg" type="file" accept="image/*" />
      <div class="row">
        <button class="btn" type="submit">Guardar registro</button>
        <button class="btn ok" type="button" id="btnResolve">Marcar como resuelta</button>
      </div>
    </form>` : ""}

    ${isOwner && a.status === "resuelta" ? `
    <div class="card"><h4>¿Está conforme con la solución?</h4>
      <div class="row"><button class="btn ok" id="btnOk">✔ Aceptar</button><button class="btn bad" id="btnNo">✖ Rechazar</button></div>
      <div id="rejectBox" class="hidden"><textarea id="rejTxt" placeholder="Indique por qué no acepta la solución"></textarea>
      <button class="btn bad" id="btnSendRej">Enviar rechazo</button></div></div>` : ""}

    ${(isTech || me.role === "admin") && a.techId ? `<div id="chatArea" class="card"></div>` : ""}
  `;

  // registros en vivo
  regUnsub = onSnapshot(query(collection(db, "averias", a.id, "registros"), orderBy("createdAt")), (s) => {
    $("#regs").innerHTML = s.docs.length ? s.docs.map(d => { const r = d.data();
      return `<div class="reg"><small class="muted">${esc(r.techName)} · ${fmt(r.createdAt)}</small><br>${esc(r.comment)}
      ${r.imageUrl ? `<img class="img-prev" src="${r.imageUrl}" />` : ""}</div>`; }).join("") : `<p class="muted">Aún sin registros.</p>`;
  });

  if ($("#chatArea")) renderChat(a);

  if ($("#fReg")) {
    $("#fReg").onsubmit = async (e) => {
      e.preventDefault();
      const imageUrl = await uploadImg($("#rImg").files[0], a.id);
      await addDoc(collection(db, "averias", a.id, "registros"), {
        techId: me.uid, techName: me.name, comment: $("#rTxt").value, imageUrl, createdAt: serverTimestamp()
      });
      if (a.status === "asignada" || a.status === "rechazada") await updateDoc(doc(db, "averias", a.id), { status: "en_proceso" });
      e.target.reset();
    };
    $("#btnResolve").onclick = async () => {
      await updateDoc(doc(db, "averias", a.id), { status: "resuelta", resolvedAt: serverTimestamp() });
      closeModal();
    };
  }
  if ($("#btnOk")) {
    $("#btnOk").onclick = async () => {
      await updateDoc(doc(db, "averias", a.id), { status: "cerrada", conformity: true, closedAt: serverTimestamp() });
      closeModal();
    };
    $("#btnNo").onclick = () => $("#rejectBox").classList.remove("hidden");
    $("#btnSendRej").onclick = async () => {
      const why = $("#rejTxt").value.trim();
      if (!why) return alert("Debe indicar el motivo.");
      await updateDoc(doc(db, "averias", a.id), { status: "rechazada", conformity: false, rejectionReason: why });
      closeModal();
    };
  }
}

/* ---------------- ESTADÍSTICAS ---------------- */
function viewStats() {
  const today = new Date().toISOString().slice(0, 10);
  const monthAgo = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  $("#content").innerHTML = `
  <div class="card"><h3>Estadísticas</h3>
    <div class="row"><div><label class="muted">Desde</label><input type="date" id="sFrom" value="${monthAgo}"></div>
    <div><label class="muted">Hasta</label><input type="date" id="sTo" value="${today}"></div>
    <div><label class="muted">&nbsp;</label><button class="btn" id="sGo">Generar</button></div></div></div>
  <div id="statsOut"></div>`;
  $("#sGo").onclick = runStats; runStats();
}
async function runStats() {
  const from = Timestamp.fromDate(new Date($("#sFrom").value + "T00:00:00"));
  const to = Timestamp.fromDate(new Date($("#sTo").value + "T23:59:59"));
  const s = await getDocs(query(collection(db, "averias"), where("createdAt", ">=", from), where("createdAt", "<=", to)));
  const arr = s.docs.map(d => ({ id: d.id, ...d.data() }));
  const total = arr.length;
  const pct = (n) => total ? ((n / total) * 100).toFixed(1) + "%" : "0%";

  const group = (keyFn) => arr.reduce((m, a) => { const k = keyFn(a); (m[k] ||= []).push(a); return m; }, {});
  const sec = (title, html) => `<div class="card"><h3>${title}</h3><div class="tablewrap">${html}</div></div>`;

  // Por departamento
  const byDept = group(a => a.department);
  const deptRows = Object.entries(byDept).map(([d, l]) => {
    const hw = l.filter(a => a.type === "hardware").length, sw = l.length - hw;
    return `<tr><td>${esc(d)}</td><td>${l.length}</td><td>${pct(l.length)}</td><td>${hw} (${l.length ? (hw / l.length * 100).toFixed(0) : 0}%)</td><td>${sw} (${l.length ? (sw / l.length * 100).toFixed(0) : 0}%)</td>
    <td><div class="bar" style="width:${total ? l.length / total * 100 : 0}%"></div></td></tr>`;
  }).join("");

  // Por categoría
  const byCat = group(a => a.category.toLowerCase());
  const catRows = Object.entries(byCat).sort((a, b) => b[1].length - a[1].length).map(([c, l]) =>
    `<tr><td>${esc(c)}</td><td>${l.length}</td><td>${pct(l.length)}</td><td><div class="bar" style="width:${l.length / total * 100}%"></div></td></tr>`).join("");

  // Por técnico
  const byTech = group(a => a.techName || "(sin asignar)");
  const avg = (xs) => xs.length ? Math.round(xs.reduce((s, x) => s + x, 0) / xs.length) : null;
  const techRows = Object.entries(byTech).filter(([t]) => t !== "(sin asignar)").map(([t, l]) => {
    const solved = l.filter(a => a.resolvedAt);
    const dur = (x) => mins(x.assignedAt, x.resolvedAt);
    const hw = solved.filter(a => a.type === "hardware").map(dur).filter(x => x != null);
    const sw = solved.filter(a => a.type === "software").map(dur).filter(x => x != null);
    const resp = l.map(a => mins(a.createdAt, a.assignedAt)).filter(x => x != null);
    const detail = solved.map(a => `${esc(a.title)}: ${fmtMin(dur(a))}`).join("<br>");
    return `<tr><td>${esc(t)}</td><td>${l.length}</td><td>${solved.length}</td><td>${fmtMin(avg(resp))}</td>
      <td>${fmtMin(avg([...hw, ...sw]))}</td><td>${fmtMin(avg(hw))}</td><td>${fmtMin(avg(sw))}</td><td class="muted">${detail || "—"}</td></tr>`;
  }).join("");

  const estados = Object.entries(group(a => a.status)).map(([k, l]) => `${badge(k)} ${l.length} (${pct(l.length)})`).join(" &nbsp; ");

  $("#statsOut").innerHTML = `
    <div class="card"><b>Total en el rango: ${total}</b><p>${estados}</p></div>
    ${sec("Por departamento", `<table><tr><th>Departamento</th><th>Total</th><th>%</th><th>Hardware</th><th>Software</th><th></th></tr>${deptRows}</table>`)}
    ${sec("Por técnico", `<table><tr><th>Técnico</th><th>Asignadas</th><th>Resueltas</th><th>Resp. prom.</th><th>Atención prom.</th><th>Hardware</th><th>Software</th><th>Tiempos exactos</th></tr>${techRows || "<tr><td colspan=8>Sin datos</td></tr>"}</table>`)}
    ${sec("Por tipo de servicio / clasificación", `<table><tr><th>Clasificación</th><th>Total</th><th>%</th><th></th></tr>${catRows}</table>`)}`;
}