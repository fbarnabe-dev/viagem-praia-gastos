# viagem-praia-gastos

App web estático para lançar e dividir os gastos de uma viagem entre amigos.
Os dados ficam no Firebase (Firestore) e são compartilhados em tempo real por um
código de grupo, enviado no link (`...#código`).

- `index.html`, `app.js`, `boot.js`: o app.
- `vendor/fb.js`: SDK do Firebase empacotado.
- `sw.js`, `manifest.webmanifest`, `icon-*.png`: instalação na tela inicial e uso offline.
- `firestore.rules`: regras de segurança que devem ser coladas no console do Firebase
  (Firestore Database → Regras). Elas limitam o tamanho dos dados e permitem encerrar a
  viagem somente com a senha de administrador.
