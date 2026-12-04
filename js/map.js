/* ═══════════ 伽蓝经纬 · 城市舆图（L.CRS.Simple 示意平面） ═══════════
   城墙/宫城/金墉 · 城门符号 · 河渠 · 里坊/衙署 · 伽蓝点（分卷五色，径=条目字数）
   坐标=build_data.py 示意米制（x 东 y 北）；传 Leaflet 用 [y, x] */

const QLMAP = (() => {
  let map, selId = null, hlId = null, volFilter = null;
  let onTemple = null, onGate = null, onWard = null, onOffice = null, onWestStop = null;
  let scene = "city";
  const layers = {};
  let westLayers = null;

  const ll = p => [p[1], p[0]];                       /* [x,y] → latLng */
  const volColor = v => VOL_COLORS[v] || "#5a8368";
  const radiusOf = t => Math.max(5, Math.min(15, Math.sqrt(t.chars / 60)));

  function init() {
    initCity();
    /* 面板开合不触发 moveend，但它是遮挡物——class 一变即按面板终位重排（面板量布局盒，见 declutterLabels） */
    const pn0 = document.getElementById("panel");
    if (pn0) new MutationObserver(declutterLabels)
      .observe(pn0, { attributes: true, attributeFilter: ["class"] });
    /* 手机纲目抽屉开合同理：body.rail-open 一变即排一次（收起那一拍抽屉还在原位，隐着的照旧），滑动 300ms 收尾再排一次 */
    new MutationObserver(() => { declutterLabels(); setTimeout(declutterLabels, 330); })
      .observe(document.body, { attributes: true, attributeFilter: ["class"] });
  }

  /* ── 场景切换：城图（CRS.Simple）⇄ 西行（WGS84 无瓦片示意） ── */
  function setScene(s) {
    if (s === scene) return;
    scene = s;
    if (map) { map.remove(); map = null; }
    westLayers = null;
    Object.keys(layers).forEach(k => { layers[k] = null; });
    if (s === "west") initWest();
    else initCity();
  }

  function toCity() {
    if (scene !== "city" && map) setScene("city");
  }

  function initCity() {
    scene = "city";
    map = L.map("map", {
      crs: L.CRS.Simple,
      attributionControl: false, zoomControl: true,
      minZoom: QL_CONF.minZoom, maxZoom: QL_CONF.maxZoom,
      zoomSnap: 0.25, zoomDelta: 0.5,
      center: ll(QL_CONF.homeView.center), zoom: QL_CONF.homeView.zoom,
      /* maxBounds 须大于最小级别下的整幅视窗（1440×900 @-3.5 ≈ 16.3×10.2km），否则取景被拉偏 */
      maxBounds: L.latLngBounds(ll([-7000, -4600]), ll([9900, 6900])),
      maxBoundsViscosity: .7,
    });
    ["guo", "mang", "river", "wall", "axis", "ward", "office", "landmark",
     "gate", "temple", "focus"].forEach(k => { layers[k] = L.layerGroup().addTo(map); });
    renderCity();
    renderGates();
    renderTemples();
    renderAux();
    /* 用户尚未动图时，窗口尺寸变化（含移动端转屏）重新取景；动过则尊重用户 */
    map.on("zoomstart movestart", () => { if (!fitting) userMoved = true; });
    /* 避让在移动结束后跑（缩放结束必伴随 moveend）：遮挡集含已开面板与随视图移动的标签边线，平移后也会变 */
    map.on("moveend", declutterLabels);
    map.on("resize", () => {
      if (userMoved || !map) return;
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => fitHome(false), 160);
    });
    fitHome(false);
  }

  /* ── 标签避让：按优先级贪心放置，与已放者相交即隐藏；界面遮挡物探进文字盒超过 2px 才整条隐去（moveend 后跑） ──
     优先级：门/城名/水名（常显，占位不隐藏）> 选中寺 > 寺名 > 名物 > 里坊小字（仅 z≥-2 近观出现）。
     全城取景后城内 11 寺挤在 350×460px 里，不做避让则「长秋寺/建中寺」等成堆互压（v10 亲验）；
     界面遮挡原先不算数——锚点落在左栏/面板边线附近的标签被切掉半截（承梦华站同款规则） */
  /* 文字盒 = 边框盒去内边距与边线。不按面积比例判遮挡：同款标签「河內」只被面板压去三成面积，「內」字却少了三分之一（汉志实测）；
     只压到内边距的留着 */
  function textBox(el){
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el), n = s => parseFloat(s) || 0;
    const l = n(cs.paddingLeft) + n(cs.borderLeftWidth), t = n(cs.paddingTop) + n(cs.borderTopWidth);
    const rr = n(cs.paddingRight) + n(cs.borderRightWidth), b = n(cs.paddingBottom) + n(cs.borderBottomWidth);
    return { left: r.left + l, top: r.top + t, right: r.right - rr, bottom: r.bottom - b };
  }
  function declutterLabels() {
    if (!map || scene !== "city") return;
    const mc = map.getContainer();
    mc.classList.toggle("z-near", map.getZoom() >= -2);
    const pri = e => e.classList.contains("hl") ? 1
      : e.classList.contains("galab") ? 2
      : e.classList.contains("bridgesym") ? 3
      : e.classList.contains("wardlab") ? 4 : 0;
    const els = Array.from(mc.querySelectorAll(
      ".gatesym, .citylab, .riverlab, .axislab, .guolab, .manglab, .galab, .bridgesym, .wardlab"));
    els.forEach(e => { e.style.display = ""; });
    /* 界面遮挡物（左栏/页签/检索框/底栏/循读栏/已开面板）：探进文字盒超过 2px 才整条隐去，只压到内边距的留着 */
    const obst = ["#rail", "#railtoggle", "#modes", "#searchwrap", "#fbar", "#readerbar:not(.hidden)", "#map .leaflet-control-zoom"]
      .map(s => document.querySelector(s))
      .filter(e => e && e.getBoundingClientRect().width > 0)
      .map(e => e.getBoundingClientRect());
    /* 已开面板量布局盒（offsetLeft / offsetWidth，与 viewInsets 同法），不量 getBoundingClientRect：滑入是 transform 过渡，
       开屏负载重时会拖过 1 秒——「class 变化后等一拍再排」与飞行收尾的 moveend 都可能落在滑入途中，量到的是途中的矩形，
       终位之下的标签没隐去、此后再无人排（寰宇实测 5 次漏 3 次）。布局盒不受变换影响 */
    const pn = document.getElementById("panel");   // fixed 定位：offsetParent 为 null，offset 即视口坐标（页面不滚动）
    if (pn && pn.classList.contains("open"))
      obst.push({ left: pn.offsetLeft, top: pn.offsetTop, right: pn.offsetLeft + pn.offsetWidth, bottom: pn.offsetTop + pn.offsetHeight });
    /* 窗口边同理：文字盒越出地图容器超过 2px，露出的也是半截（长条标注「外城（方圓四十里）」在手机上被右缘切去大半）。容器之外按四条遮挡带算，与界面遮挡物走同一条判法 */
    const cr = mc.getBoundingClientRect();
    obst.push(
      { left: cr.left - 1e4, top: cr.top - 1e4, right: cr.left, bottom: cr.bottom + 1e4 },
      { left: cr.right, top: cr.top - 1e4, right: cr.right + 1e4, bottom: cr.bottom + 1e4 },
      { left: cr.left - 1e4, top: cr.top - 1e4, right: cr.right + 1e4, bottom: cr.top },
      { left: cr.left - 1e4, top: cr.bottom, right: cr.right + 1e4, bottom: cr.bottom + 1e4 });
    const placed = [];
    els.map(e => ({ e, p: pri(e), r: e.getBoundingClientRect() }))
      .filter(o => o.r.width > 0)
      .sort((a, b) => a.p - b.p)
      .forEach(o => {
        const r = o.r, g = 2;
        const hit = placed.some(p => r.left < p.right + g && r.right > p.left - g
                                     && r.top < p.bottom + g && r.bottom > p.top - g);
        const c = textBox(o.e);
        const buried = obst.some(p => Math.min(c.right, p.right) - Math.max(c.left, p.left) > 2
                                  && Math.min(c.bottom, p.bottom) - Math.max(c.top, p.top) > 2);
        if (hit || buried) o.e.style.display = "none";
        else placed.push(r);
      });
  }

  /* 界面遮挡区 → fitBounds 内边距：地图通栏 fixed，左栏/顶栏/底栏压在上面，取景须避开（按实际 DOM 量，不手填） */
  function uiInsets() {
    const edge = (sel, k) => {
      const e = document.querySelector(sel);
      return e ? Math.round(e.getBoundingClientRect()[k]) : 0;
    };
    const railRight = Math.min(Math.max(0, edge("#rail", "right")), window.innerWidth * .3);
    const top = Math.max(edge("#modes", "bottom"), edge("#searchwrap", "bottom"), 0);
    const fbarTop = edge("#fbar", "top");
    const bottom = fbarTop > 0 ? Math.max(0, window.innerHeight - fbarTop) : 0;   // 无底栏（断言页简化 DOM）即 0，否则底边距=整屏高、可用高度为负
    return { paddingTopLeft: [railRight + 8, top + 6], paddingBottomRight: [8, bottom + 6] };
  }

  /* 面板遮挡下的可视留白（旗舰站 viewInsets 同构——建站时未抄全，此前点目标一律按整窗居中：
     面板开着时目标挤在可视地图区右侧，离面板左缘只有百余像素）。
     open：true = 随后必开面板（本站点飞行无不如此——openTemple / openGate / openAux 皆先飞后给 #panel 加 .open）。
     面板按布局盒量（offsetLeft / offsetTop），不受滑入动画进度影响。
     窄屏面板若在底部成抽屉（布局盒上缘落在容器下段）→ 让下；否则是右侧卷宗 → 让右。面板横跨整幅时无可让之位，不让。
     基础留白 {l,t,r,b} = {24,92,12,50}：顶栏实测（页签 0–50 · 检索框 52–85）与底栏实测高 44px + 余量（1440×900）。 */
  function viewInsets(open) {
    const sz = map.getSize(), ins = { l: 24, t: 92, r: 12, b: 50 };
    const rr = document.getElementById("rail"), pn = document.getElementById("panel");
    const tg = document.getElementById("railtoggle");
    /* 手机抽屉态（「纲目」按钮显示着）：面板开着、随后必开，或抽屉正拉着（取景由抽屉里的点击触发，面板随即开、抽屉即收）——只留基础留白；
       平时只让「纲目」按钮。不按拉开的抽屉 / 挪到抽屉右沿的按钮量：取景那一拍它们随即退场，按它们让位，关面板后目标偏到一侧
       （寰宇实测：留白 282px，一道的州印挤在右侧 96px 窄带里）。屏外的左栏不能量矩形：宽度照旧 >0，滑动途中还量到半截 */
    if (tg && getComputedStyle(tg).display !== "none") {
      if (open === true || pn.classList.contains("open") || document.body.classList.contains("rail-open")) { /* 不让 */ }
      else ins.l = Math.max(ins.l, tg.getBoundingClientRect().right + 12);
    } else if (rr && rr.getBoundingClientRect().width > 0) ins.l = Math.max(ins.l, rr.getBoundingClientRect().right + 24);
    /* 显示与否看 getClientRects（display:none 即 0）——fixed 定位的元素 offsetParent 恒为 null，拿它判断会把面板整段跳过 */
    if (pn && pn.getClientRects().length && (open === true || pn.classList.contains("open"))){
      /* 抽屉还是卷宗看布局盒上缘：抽屉贴底（上缘落在容器下段），卷宗自顶栏下沿起。不能问计算样式 top 是否为 auto——
         定位元素的 top 解析值是用值（像素），抽屉也返回 "248px" */
      if (pn.offsetTop > sz.y * .25) ins.b = Math.max(ins.b, sz.y - pn.offsetTop + 12);
      else ins.r = Math.max(ins.r, sz.x - pn.offsetLeft + 12);
    }
    /* 留白不按比例收（旗舰的 .58/.6 收缩在这里反而不利）：窗口越窄，收剩的偏移越把目标推向面板边线、把取景挤到面板底下
       （梦华实测：1100 宽落点偏离带正中 47px；390 手机全屏卷宗下落点 x=95，正中应为 201）。只在面板横跨整幅（窄屏全屏卷宗，左右无可让之位）或竖跨整幅时不让——
       关掉面板后目标仍在正中 */
    if (ins.l + ins.r >= sz.x) ins.r = 12;
    if (ins.t + ins.b >= sz.y) ins.b = 50;
    return ins;
  }

  /* 点目标飞行：视心 = 目标 + (r−l)/2, (b−t)/2，目标即落在未被遮挡区的中心。
     按飞行收尾的那一级投影（旗舰 safeFlyTo 同口径）：动画态 flyTo 收尾不经 _limitZoom、不吸附缩放，传入级数原样生效
     （寺名 −0.4 若先吸附到 −0.5 再投影，偏移多出 2^0.1 倍、目标偏 12px）；仅 animate:false / 无 3D 变换
     （flyTo 转交 setView、会吸附）才按吸附后的级别投影 */
  function flyFocus(pos, zoom, opts) {
    const i = viewInsets(true), any3d = L.Browser.any3d, snap = any3d ? map.options.zoomSnap : 1;
    const z = (any3d && !(opts && opts.animate === false)) || !snap ? zoom
      : Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), Math.round(zoom / snap) * snap));
    const p = map.project(ll(pos), z);
    p.x += (i.r - i.l) / 2; p.y += (i.b - i.t) / 2;
    map.flyTo(map.unproject(p, z), zoom, opts);
  }

  /* 西行全程取景（入景 initWest / 全城 fitAll 共用）：按面板留白 fitBounds 之外，再把缩放按「可见带宽」收一档——
     西图 maxBounds（经度 50–130°，跨 80°）在这些缩放级下窄于视窗（z3.5 时视窗宽 ≈179°），Leaflet 的
     _limitCenter 遇「视窗⊇maxBounds」会把视心强行居中到 maxBounds 中心（_getBoundsOffset 居中分支），
     fitBounds 算出的居中在取景落定即被覆盖——只按留白 fit 时东端一站（京师）仍压进面板下 40 余像素。
     故以 maxBounds 视心（像素位恒在 sz.x/2）为轴、可见带 [l, sz.x−r] 为界反解各站可容的最高缩放级，
     与留白 fit 的缩放取小后一次 setView 到位。 */
  function fitWestRoute(pts, open) {
    const i = viewInsets(open), sz = map.getSize(), s = map.options.zoomSnap;
    const fit = map.getBoundsZoom(L.latLngBounds(pts).pad(0.18), false, L.point(i.l + i.r, i.t + i.b));
    const mb = map.options.maxBounds;
    let z = fit;
    if (mb) {
      const c = mb.getCenter();
      pts.forEach(p => {
        const room = p[1] >= c.lng ? sz.x - i.r - sz.x / 2 : sz.x / 2 - i.l;
        if (p[1] !== c.lng && room > 0)
          z = Math.min(z, s ? Math.floor(Math.log2(room * 360 / (Math.abs(p[1] - c.lng) * 256)) / s) * s : fit);
      });
    }
    map.setView(mb ? mb.getCenter() : map.getCenter(), z);
  }

  /* 全城实界：43 寺 ∪ 内城（范围出自数据，不手填坐标） */
  function cityContentBounds() {
    return L.latLngBounds(QLZ.temples.map(t => t.pos).concat(QLZ.city.wall).map(ll));
  }

  let homeView = null, userMoved = false, fitting = false, resizeTimer = 0;
  function fitHome(animate) {
    if (!map) return;
    fitting = true;
    try {
      map.fitBounds(cityContentBounds(), Object.assign({ animate: !!animate, duration: .8 }, uiInsets()));
      homeView = { center: map.getCenter(), zoom: map.getZoom() };
    } finally {
      fitting = false;
    }
  }

  /* ── 西行场景：宋云行纪 20 站小比例尺示意（无外部瓦片，自绘底） ── */
  function initWest() {
    scene = "west";
    const stops = window.QL_SONGYUN ? window.QL_SONGYUN.stops : [];
    map = L.map("map", {
      attributionControl: false, zoomControl: true,
      minZoom: 3, maxZoom: 8, zoomSnap: 0.5,
      center: [36.5, 92], zoom: 4,
      maxBounds: L.latLngBounds([10, 50], [55, 130]), maxBoundsViscosity: .6,
    });
    westLayers = { route: L.layerGroup().addTo(map), stop: L.layerGroup().addTo(map) };
    if (!stops.length) return;
    const pts = stops.map(s => s.wgs);
    L.polyline(pts, { color: "#8e2b22", weight: 2.4, opacity: .85,
                      dashArray: "1 7", lineCap: "round" })
      .bindTooltip("宋云使西域 · 神龟元年—正光二年（518–521）", { sticky: true })
      .addTo(westLayers.route);
    stops.forEach((s, i) => {
      const edge = i === 0 || i === stops.length - 1;
      L.circleMarker(s.wgs, {
        radius: edge ? 6 : 4.5, color: "#f6f3e6", weight: 1.6,
        fillColor: edge ? "#7e2b1f" : "#a8874a", fillOpacity: .95, className: "westdot",
      }).bindTooltip(
        `<b style="font-family:KaiTi,serif;font-size:14px">${s.name}</b>` +
        ` <span style="color:#84929a">${s.cat}</span><br>` +
        `<span class="tipatt">今地：${s.today}</span><br>` +
        `${s.li ? "原文里程 " + s.li + " · " : ""}src:derived·infer` +
        `<br><span class="tipatt">「${s.cite.slice(0, 46)}…」</span>`,
        { direction: "top", opacity: .96, className: "ftip" })
        .on("click", () => onWestStop && onWestStop(s, i))
        .addTo(westLayers.stop);
      L.marker([s.wgs[0] + 0.25, s.wgs[1]], {
        icon: L.divIcon({ className: "", iconSize: null,
                          html: `<span class="westlab${edge ? " edge" : ""}">${s.name}</span>` }),
        interactive: false,
      }).addTo(westLayers.stop);
    });
    /* 西行入景随后必开面板（westOn / openWestStop 皆先取景后给 #panel 加 .open）——按面板让位取景 */
    fitWestRoute(pts, true);
  }

  /* ── 城市骨架 ── */
  function renderCity() {
    const c = QLZ.city;
    /* 外郭（虚界） */
    /* 城垣/轴线的提示一律 sticky 跟随光标：非 sticky 时锚在多边形中心，中心一落到顶栏底下，
       提示就被页签遮掉半截（v10 亲验缺陷） */
    L.polygon(c.guo.rect.map(ll), { className: "guoline", color: "#9a8f6d", weight: 1.2,
      dashArray: "6 8", fill: false, interactive: true })
      .bindTooltip(`外郭示意 · ${c.guo.att}`, { direction: "top", sticky: true }).addTo(layers.guo);
    label((-2620 + 5460) / 2, -1560, "外郭（东西二十里 · 南北十五里）", "guolab", layers.guo);
    /* 邙山 */
    L.polygon(c.mangshan.band.map(ll), { className: "mangband", color: "#a79a72",
      weight: 1, fill: true, fillColor: "#c9bd93", fillOpacity: .3 })
      .bindTooltip(`邙山 · ${c.mangshan.att}`, { direction: "top", sticky: true }).addTo(layers.mang);
    label((-2620 + 5460) / 2, 4620, "邙  山", "manglab", layers.mang);
    /* 河渠 */
    c.rivers.forEach(r => {
      L.polyline(r.pts.map(ll), { className: "riverline", color: "#4a7a9b", weight: 3,
        opacity: .75, smoothFactor: 1 })
        .bindTooltip(`${r.name} · ${r.att}`, { direction: "top", sticky: true })
        .addTo(layers.river);
      const mid = r.pts[Math.floor(r.pts.length / 2)];
      label(mid[0], mid[1] + 90, r.name, "riverlab", layers.river);
    });
    /* 内城城墙 */
    L.polygon(c.wall.map(ll), { className: "wallface", color: "#5c5138", weight: 4,
      fillColor: "#efe9d2", fillOpacity: .45 })
      .bindTooltip("北魏洛阳内城 · 示意轮廓 2,800×3,700m（考古常识量级）", { direction: "top", sticky: true })
      .addTo(layers.wall);
    /* 宫城 + 金墉 */
    L.polygon(c.palace.map(ll), { color: "#8e2b22", weight: 2, fillColor: "#c8a06a",
      fillOpacity: .5 })
      .bindTooltip("宫城（太极殿—阊阖门轴线）· 示意", { direction: "top", sticky: true }).addTo(layers.wall);
    L.polygon(c.jintang.map(ll), { color: "#6b5a8e", weight: 2, fillColor: "#b9aede",
      fillOpacity: .55 })
      .bindTooltip("金墉城 · 卷一「瑶光寺北有承明门，有金墉城，即魏氏所筑」", { direction: "top", sticky: true })
      .addTo(layers.wall);
    label(1550, 3480, "宫城", "citylab", layers.wall);
    label(250, 3400, "金墉城", "citylab small", layers.wall);
    /* 铜驼中轴 */
    L.polyline(c.axis.map(ll), { color: "#a8874a", weight: 2.6, dashArray: "10 6",
      opacity: .9 }).bindTooltip("中轴御道（宣阳门—阊阖门）", { direction: "top", sticky: true })
      .addTo(layers.axis);
    label(1400, 1100, "御  道", "axislab", layers.axis);
  }

  function label(x, y, text, cls, layer, dir = "center") {
    L.marker(ll([x, y]), {
      icon: L.divIcon({ className: "", html: `<span class="${cls}">${text}</span>`, iconSize: null }),
      interactive: false,
    }).addTo(layer);
  }

  /* ── 城门 ── */
  function renderGates() {
    layers.gate.clearLayers();
    QLZ.gates.forEach(g => {
      const m = L.marker(ll(g.pos), {
        icon: L.divIcon({
          className: "",
          html: `<span class="gatesym w${g.wall}">${g.disp || g.name}</span>`,
          iconSize: null, iconAnchor: [0, 0],
        }),
      });
      m.bindTooltip(`<b>${g.disp || g.name}</b> · ${g.wall === "宫" ? "宫城门" : g.wall + "墙"}<br>` +
        `<span class="tipatt">${g.att}</span><br>全书提及 ${g.mention} 次`,
        { direction: "top", opacity: .96, className: "ftip" });
      m.on("click", () => onGate && onGate(g));
      m.addTo(layers.gate);
    });
  }

  /* ── 伽蓝点 ── */
  function renderTemples() {
    if (scene !== "city" || !layers.temple) return;
    layers.temple.clearLayers();
    QLZ.temples.forEach(t => {
      if (volFilter && !volFilter.has(t.vol)) return;
      const sel = t.id === selId;
      const dot = L.circleMarker(ll(t.pos), {
        radius: radiusOf(t) + (sel ? 3 : 0),
        color: sel ? "#b23a2e" : "#f6f3e6",
        weight: sel ? 2.6 : 1.6,
        fillColor: volColor(t.vol), fillOpacity: .92,
        className: "galandot",
      });
      dot.bindTooltip(
        `<b style="font-family:KaiTi,serif;font-size:14px;letter-spacing:2px">${t.name}</b>` +
        ` <span style="color:#84929a">卷${t.vol}·${VOL_NAMES[t.vol]}</span><br>` +
        `<span class="tipatt">${t.loc || "方位未明载"}</span><br>` +
        `条目 ${t.chars} 字 · 全书出场 ${t.mention} 次` +
        (t.conf === "infer" ? " · <i>区位示意</i>" : ""),
        { direction: "top", opacity: .96, className: "ftip" });
      dot.on("click", () => onTemple && onTemple(t));
      dot.addTo(layers.temple);
      /* 寺名常显标签（高 zoom 时显示，避免远观拥挤——CSS 控制） */
      L.marker(ll([t.pos[0], t.pos[1] + 40]), {
        icon: L.divIcon({ className: "", iconSize: null,
          html: `<span class="galab v${t.vol}${t.id === hlId ? " hl" : ""}" data-tid="${t.id}">${t.name}</span>` }),
        interactive: false,
      }).addTo(layers.temple);
    });
    declutterLabels();
  }

  /* ── 里坊 / 衙署 / 地标 ── */
  function renderAux() {
    QLZ.wards.forEach(w => {
      const m = L.rectangle(L.latLngBounds(ll([w.pos[0] - 55, w.pos[1] - 55]),
                                           ll([w.pos[0] + 55, w.pos[1] + 55])), {
        color: "#7d8a5a", weight: 1.2, fillColor: "#b5c08e", fillOpacity: .8, className: "wardsq",
      });
      m.bindTooltip(`<b>${w.name}</b> · 里坊/市<br><span class="tipatt">${w.att}</span>`,
        { direction: "top", opacity: .95 });
      m.on("click", () => onWard && onWard(w));
      m.addTo(layers.ward);
      L.marker(ll([w.pos[0], w.pos[1]]), {
        icon: L.divIcon({ className: "", iconSize: null, html: `<span class="wardlab">${w.name}</span>` }),
        interactive: false,
      }).addTo(layers.ward);
    });
    QLZ.offices.forEach(o => {
      const m = L.marker(ll(o.pos), {
        icon: L.divIcon({ className: "", iconSize: [10, 10],
          html: `<span class="offsym"></span>` }),
      });
      m.bindTooltip(`<b>${o.name}</b> · 衙署/宫室<br><span class="tipatt">${o.att}</span>`,
        { direction: "top", opacity: .95 });
      m.on("click", () => onOffice && onOffice(o));
      m.addTo(layers.office);
    });
    QLZ.landmarks.forEach(k => {
      L.marker(ll(k.pos), {
        icon: L.divIcon({ className: "", iconSize: null,
          html: `<span class="bridgesym">${k.name}</span>` }),
      }).bindTooltip(`<b>${k.name}</b><br><span class="tipatt">${k.att}</span>`,
        { direction: "top" }).addTo(layers.landmark);
    });
  }

  /* ── 选中 / 高亮 / 飞行 ── */
  function selectTemple(id, opt = {}) {
    toCity();
    selId = id;
    renderTemples();
    const t = QLZ.temples.find(x => x.id === id);
    if (t && opt.fly !== false && map) {
      flyFocus(t.pos, Math.max(map.getZoom(), -0.4), { duration: .9 });
    }
    focusRing(t);
  }

  function focusRing(t) {
    if (scene !== "city" || !layers.focus) return;
    layers.focus.clearLayers();
    if (!t) return;
    L.circleMarker(ll(t.pos), {
      radius: radiusOf(t) + 9, color: "#b23a2e", weight: 1.6,
      fill: false, dashArray: "4 4", className: "focusring",
    }).addTo(layers.focus);
  }

  function highlight(id, on) {
    hlId = on ? id : null;
    renderTemples();
  }

  function flyTo(pos, zoom) {
    toCity();
    if (!map) return;
    flyFocus(pos, zoom != null ? zoom : Math.max(map.getZoom(), -0.4), { duration: .9 });
  }

  function fitAll() {
    if (scene === "west" && map) {                    /* 西行场景：全程视图 */
      const pts = (window.QL_SONGYUN ? window.QL_SONGYUN.stops : []).map(s => s.wgs);
      if (pts.length) fitWestRoute(pts, false);       /* 「全城」按钮不开面板——按面板当前开合让位 */
      return;
    }
    if (!map) return;
    /* 全图 = 外郭 + 邙山；同样避开界面遮挡区 */
    map.fitBounds(L.latLngBounds(ll([-2700, -2400]), ll([5500, 5100])),
      Object.assign({ animate: true, duration: .8 }, uiInsets()));
  }

  function home() {
    toCity();
    if (!map) return;
    if (!homeView) { fitHome(true); return; }
    map.flyTo(homeView.center, homeView.zoom, { duration: .8 });
  }

  return {
    init, selectTemple, highlight, flyTo, fitAll, home, renderTemples,
    setScene, get scene() { return scene; },
    get map() { return map; },
    set onTemple(fn) { onTemple = fn; },
    set onGate(fn) { onGate = fn; },
    set onWard(fn) { onWard = fn; },
    set onOffice(fn) { onOffice = fn; },
    set onWestStop(fn) { onWestStop = fn; },
    setVolFilter(vols) {
      /* vols: null=全部；Set(卷号) 则只显所选 */
      volFilter = vols;
      renderTemples();
    },
  };
})();
window.QLMAP = QLMAP;
