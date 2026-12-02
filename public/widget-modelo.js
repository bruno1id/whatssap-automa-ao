/* Widget "Fale com a Vision" — cole no site: <script src="https://SEU-SERVIDOR/widget.js" async></script> */
(function () {
  var numero = __NUMERO__;
  var mensagem = __MENSAGEM__;
  var titulo = __TITULO__;
  if (!numero || document.getElementById('vision-wa-widget')) return;

  var css = '#vision-wa-widget{position:fixed;right:20px;bottom:20px;z-index:99999;display:flex;align-items:center;gap:10px;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif}' +
    '#vision-wa-widget .vw-balao{background:#fff;color:#0f2a3a;padding:10px 14px;border-radius:14px;box-shadow:0 6px 24px rgba(15,42,58,.18);font-size:14px;font-weight:600;cursor:pointer;opacity:0;transform:translateY(6px);transition:all .3s}' +
    '#vision-wa-widget.vw-mostrar .vw-balao{opacity:1;transform:none}' +
    '#vision-wa-widget .vw-botao{width:60px;height:60px;border-radius:50%;background:#12b5c3;border:0;cursor:pointer;display:flex;align-items:center;justify-content:center;box-shadow:0 6px 24px rgba(18,181,195,.45);transition:transform .2s}' +
    '#vision-wa-widget .vw-botao:hover{transform:scale(1.07)}' +
    '@media(max-width:480px){#vision-wa-widget .vw-balao{display:none}}';
  var estilo = document.createElement('style');
  estilo.textContent = css;
  document.head.appendChild(estilo);

  var caixa = document.createElement('div');
  caixa.id = 'vision-wa-widget';
  caixa.innerHTML = '<div class="vw-balao"></div>' +
    '<button class="vw-botao" aria-label="Conversar no WhatsApp">' +
    '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M21 11.5a8.4 8.4 0 0 1-12.3 7.4L3 21l2.1-5.6A8.4 8.4 0 1 1 21 11.5z"/></svg></button>';
  caixa.querySelector('.vw-balao').textContent = titulo;

  function abrir() {
    window.open('https://wa.me/' + numero + '?text=' + encodeURIComponent(mensagem), '_blank', 'noopener');
  }
  caixa.querySelector('.vw-botao').addEventListener('click', abrir);
  caixa.querySelector('.vw-balao').addEventListener('click', abrir);
  document.body.appendChild(caixa);
  setTimeout(function () { caixa.classList.add('vw-mostrar'); }, 2500);
})();
