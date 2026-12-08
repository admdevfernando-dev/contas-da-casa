// Cole aqui a configuração do app Web do seu projeto Firebase
// (Console do Firebase > Configurações do projeto > Seus apps > SDK setup > Config).
// Esses valores não são senha: quem protege os dados são as regras do Firestore (firestore.rules).
export const firebaseConfig = {
  apiKey: "AIzaSyA0AdDCNNaljU5fduAP2mP2G4L50HuBzCk",
  authDomain: "contas-da-casa-1945a.firebaseapp.com",
  projectId: "contas-da-casa-1945a",
  storageBucket: "contas-da-casa-1945a.firebasestorage.app",
  messagingSenderId: "274753062748",
  appId: "1:274753062748:web:5177a4bf3c297d48162399"
};

// Todos os dados da casa ficam em casas/<CASA_ID>. Não precisa mudar.
export const CASA_ID = "principal";
