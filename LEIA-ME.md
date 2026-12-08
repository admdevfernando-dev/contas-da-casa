# Contas da Casa: app Android + site, com Firebase

O app controla contas fixas e variáveis e várias fontes de renda. Ele guarda o comprovante de cada pagamento e avisa no celular antes de cada vencimento, mesmo com o app fechado.

Os dados ficam no Firestore, então celular, computador e o celular da sua esposa veem as mesmas contas.

---

## O que já está configurado

- **Firebase:** projeto `contas-da-casa-1945a`, plano gratuito Spark, com login por e-mail e senha ativado e o Firestore em São Paulo. As regras liberam só `adm.dev.fernando@gmail.com` e `saellen13@gmail.com`, e só depois que o e-mail for confirmado.
- **GitHub:** a cada `git push` na branch `main`, o Actions compila o APK e publica uma nova versão em **Releases**, além do site no GitHub Pages.

Para liberar mais alguém: Console do Firebase → Firestore → Regras, acrescente o e-mail na lista e clique em Publicar. Atualize também o arquivo `firestore.rules` aqui.

## Instalar no celular

1. No celular, abra a página de Releases do repositório e baixe `ContasDaCasa.apk`.
2. Toque no arquivo. O Android vai pedir para **permitir instalar apps desta fonte**: permita.
3. Abra o app, toque em **Criar conta** com o seu e-mail e uma senha. Confirme o e-mail pelo link que chega na sua caixa (veja o spam) e toque em **Entrar**.
4. Lá embaixo, em **Lembretes**, toque em **Ativar notificações**. Se aparecer **Permitir avisos na hora certa**, toque também.
5. Sua esposa faz o mesmo no celular dela, com o e-mail `saellen13@gmail.com`.

## Trazer os dados que você já tinha

No app ou no site, vá em **Dados → Importar backup (.json)** e escolha o arquivo `backup-contas-da-casa.json`. Entram as 22 contas, os 5 pagamentos de dezembro e as entradas (Salário R$ 7.300 e Outras entradas R$ 950).

Depois, toque em cada entrada para ajustar o nome e o dia (por exemplo, separar o seu salário do salário da sua esposa). Nas contas de **Parcelamento**, toque no nome e preencha **Última parcela**: assim elas somem sozinhas quando acabarem.

## Como funcionam os avisos

- Para cada conta não paga, o app agenda dois avisos às 9h: um no prazo que você escolheu (1 a 7 dias antes) e outro no dia do vencimento. Conta atrasada recebe aviso diário.
- Os avisos são agendados no próprio celular para os próximos 3 meses. Toda vez que o app abre, ele refaz a agenda. Por isso, abra o app de vez em quando.
- Se alguém pagar uma conta pelo outro celular, o aviso do seu só some quando o seu app abrir e sincronizar.

## Atualizar o app depois

Mude o que quiser, faça `git push` e baixe o novo APK em Releases. Ele instala por cima do antigo sem perder nada, porque a assinatura é sempre a mesma (arquivo `ci/debug.keystore`).

## Rodar no computador (opcional)

```bash
npm install
npm run dev
```
O Capacitor exige **Node 24** ou mais novo.
