import type { Lang } from '../shared/langs.js';

export type MailKind = 'verify' | 'reset' | 'test' | 'changeEmail' | 'approval';

export const MAIL_TEXTS: Record<Lang, Record<MailKind, { subject: string; intro: string; button: string; outro: string }>> = {
  en: {
    verify: {
      subject: 'Confirm your Blitzwit account',
      intro: 'Hi {name}! Tap the button to confirm your email address and start hosting quizzes.',
      button: 'Confirm email',
      outro: 'The link works for 24 hours. If you did not sign up, just ignore this email.',
    },
    changeEmail: {
      subject: 'Confirm your new email address',
      intro: 'Hi {name}! Tap the button to confirm this address for your Blitzwit account.',
      button: 'Confirm email',
      outro: 'The link works for 24 hours. If you did not ask for this, just ignore this email.',
    },
    reset: {
      subject: 'Reset your Blitzwit password',
      intro: 'Hi {name}! Someone (hopefully you) asked to reset your password.',
      button: 'Choose a new password',
      outro: 'The link works for 1 hour. If you did not ask for this, your password stays the same.',
    },
    approval: {
      subject: 'New Blitzwit account waiting for approval',
      intro: '{name} signed up and is waiting for your approval.',
      button: 'Review users',
      outro: 'You get this email because new accounts need an admin to approve them.',
    },
    test: {
      subject: 'Blitzwit test email',
      intro: 'It works! Your Blitzwit server can send emails.',
      button: 'Open Blitzwit',
      outro: '',
    },
  },
  de: {
    verify: {
      subject: 'Bestätige dein Blitzwit-Konto',
      intro: 'Hallo {name}! Tippe auf den Button, um deine E-Mail-Adresse zu bestätigen und Quizze zu hosten.',
      button: 'E-Mail bestätigen',
      outro: 'Der Link gilt 24 Stunden. Wenn du dich nicht angemeldet hast, ignoriere diese E-Mail einfach.',
    },
    changeEmail: {
      subject: 'Bestätige deine neue E-Mail-Adresse',
      intro: 'Hallo {name}! Tippe auf den Button, um diese Adresse für dein Blitzwit-Konto zu bestätigen.',
      button: 'E-Mail bestätigen',
      outro: 'Der Link gilt 24 Stunden. Wenn du das nicht angefordert hast, ignoriere diese E-Mail einfach.',
    },
    reset: {
      subject: 'Setze dein Blitzwit-Passwort zurück',
      intro: 'Hallo {name}! Jemand (hoffentlich du) möchte dein Passwort zurücksetzen.',
      button: 'Neues Passwort wählen',
      outro: 'Der Link gilt 1 Stunde. Wenn du das nicht angefordert hast, bleibt dein Passwort unverändert.',
    },
    approval: {
      subject: 'Neues Blitzwit-Konto wartet auf Freigabe',
      intro: '{name} hat sich registriert und wartet auf deine Freigabe.',
      button: 'Benutzer ansehen',
      outro: 'Du bekommst diese E-Mail, weil neue Konten von einem Admin freigegeben werden müssen.',
    },
    test: {
      subject: 'Blitzwit-Test-E-Mail',
      intro: 'Es klappt! Dein Blitzwit-Server kann E-Mails verschicken.',
      button: 'Blitzwit öffnen',
      outro: '',
    },
  },
  es: {
    verify: {
      subject: 'Confirma tu cuenta de Blitzwit',
      intro: '¡Hola, {name}! Pulsa el botón para confirmar tu correo electrónico y empezar a presentar quizzes.',
      button: 'Confirmar correo',
      outro: 'El enlace funciona durante 24 horas. Si no te has registrado, ignora este correo.',
    },
    changeEmail: {
      subject: 'Confirma tu nuevo correo electrónico',
      intro: '¡Hola, {name}! Pulsa el botón para confirmar esta dirección para tu cuenta de Blitzwit.',
      button: 'Confirmar correo',
      outro: 'El enlace funciona durante 24 horas. Si no lo has pedido, ignora este correo.',
    },
    reset: {
      subject: 'Restablece tu contraseña de Blitzwit',
      intro: '¡Hola, {name}! Alguien (esperamos que tú) ha pedido restablecer tu contraseña.',
      button: 'Elegir contraseña nueva',
      outro: 'El enlace funciona durante 1 hora. Si no lo has pedido, tu contraseña no cambia.',
    },
    approval: {
      subject: 'Una cuenta nueva de Blitzwit espera aprobación',
      intro: '{name} se ha registrado y espera tu aprobación.',
      button: 'Revisar usuarios',
      outro: 'Recibes este correo porque un administrador tiene que aprobar las cuentas nuevas.',
    },
    test: {
      subject: 'Correo de prueba de Blitzwit',
      intro: '¡Funciona! Tu servidor de Blitzwit puede enviar correos.',
      button: 'Abrir Blitzwit',
      outro: '',
    },
  },
  fr: {
    verify: {
      subject: 'Confirmez votre compte Blitzwit',
      intro: 'Bonjour {name} ! Touchez le bouton pour confirmer votre adresse e-mail et commencer à animer des quiz.',
      button: 'Confirmer l’e-mail',
      outro: 'Le lien est valable 24 heures. Si vous ne vous êtes pas inscrit, ignorez cet e-mail.',
    },
    changeEmail: {
      subject: 'Confirmez votre nouvelle adresse e-mail',
      intro: 'Bonjour {name} ! Touchez le bouton pour confirmer cette adresse pour votre compte Blitzwit.',
      button: 'Confirmer l’e-mail',
      outro: 'Le lien est valable 24 heures. Si vous n’avez rien demandé, ignorez cet e-mail.',
    },
    reset: {
      subject: 'Réinitialisez votre mot de passe Blitzwit',
      intro: 'Bonjour {name} ! Quelqu’un (vous, nous l’espérons) a demandé à réinitialiser votre mot de passe.',
      button: 'Choisir un nouveau mot de passe',
      outro: 'Le lien est valable 1 heure. Si vous n’avez rien demandé, votre mot de passe ne change pas.',
    },
    approval: {
      subject: 'Un nouveau compte Blitzwit attend votre approbation',
      intro: '{name} s’est inscrit et attend votre approbation.',
      button: 'Voir les utilisateurs',
      outro: 'Vous recevez cet e-mail parce que les nouveaux comptes doivent être approuvés par un administrateur.',
    },
    test: {
      subject: 'E-mail de test Blitzwit',
      intro: 'Ça marche ! Votre serveur Blitzwit peut envoyer des e-mails.',
      button: 'Ouvrir Blitzwit',
      outro: '',
    },
  },
  it: {
    verify: {
      subject: 'Conferma il tuo account Blitzwit',
      intro: 'Ciao {name}! Tocca il pulsante per confermare il tuo indirizzo email e iniziare a condurre quiz.',
      button: 'Conferma email',
      outro: 'Il link vale 24 ore. Se non ti sei registrato, ignora questa email.',
    },
    changeEmail: {
      subject: 'Conferma il tuo nuovo indirizzo email',
      intro: 'Ciao {name}! Tocca il pulsante per confermare questo indirizzo per il tuo account Blitzwit.',
      button: 'Conferma email',
      outro: 'Il link vale 24 ore. Se non l’hai chiesto tu, ignora questa email.',
    },
    reset: {
      subject: 'Reimposta la tua password di Blitzwit',
      intro: 'Ciao {name}! Qualcuno (speriamo tu) ha chiesto di reimpostare la tua password.',
      button: 'Scegli una nuova password',
      outro: 'Il link vale 1 ora. Se non l’hai chiesto tu, la tua password resta invariata.',
    },
    approval: {
      subject: 'Un nuovo account Blitzwit attende l’approvazione',
      intro: '{name} si è registrato e attende la tua approvazione.',
      button: 'Controlla gli utenti',
      outro: 'Ricevi questa email perché i nuovi account devono essere approvati da un amministratore.',
    },
    test: {
      subject: 'Email di prova di Blitzwit',
      intro: 'Funziona! Il tuo server Blitzwit può inviare email.',
      button: 'Apri Blitzwit',
      outro: '',
    },
  },
  pt: {
    verify: {
      subject: 'Confirme sua conta do Blitzwit',
      intro: 'Olá, {name}! Toque no botão para confirmar seu e-mail e começar a apresentar quizzes.',
      button: 'Confirmar e-mail',
      outro: 'O link vale por 24 horas. Se você não se cadastrou, ignore este e-mail.',
    },
    changeEmail: {
      subject: 'Confirme seu novo e-mail',
      intro: 'Olá, {name}! Toque no botão para confirmar este endereço para sua conta do Blitzwit.',
      button: 'Confirmar e-mail',
      outro: 'O link vale por 24 horas. Se você não pediu isso, ignore este e-mail.',
    },
    reset: {
      subject: 'Redefina sua senha do Blitzwit',
      intro: 'Olá, {name}! Alguém (esperamos que você) pediu para redefinir sua senha.',
      button: 'Escolher nova senha',
      outro: 'O link vale por 1 hora. Se você não pediu isso, sua senha continua a mesma.',
    },
    approval: {
      subject: 'Nova conta do Blitzwit aguardando aprovação',
      intro: '{name} se cadastrou e aguarda sua aprovação.',
      button: 'Ver usuários',
      outro: 'Você recebe este e-mail porque novas contas precisam da aprovação de um administrador.',
    },
    test: {
      subject: 'E-mail de teste do Blitzwit',
      intro: 'Funcionou! Seu servidor Blitzwit pode enviar e-mails.',
      button: 'Abrir o Blitzwit',
      outro: '',
    },
  },
  nl: {
    verify: {
      subject: 'Bevestig je Blitzwit-account',
      intro: 'Hoi {name}! Tik op de knop om je e-mailadres te bevestigen en quizzen te gaan hosten.',
      button: 'E-mail bevestigen',
      outro: 'De link werkt 24 uur. Heb je je niet aangemeld, negeer deze e-mail dan.',
    },
    changeEmail: {
      subject: 'Bevestig je nieuwe e-mailadres',
      intro: 'Hoi {name}! Tik op de knop om dit adres voor je Blitzwit-account te bevestigen.',
      button: 'E-mail bevestigen',
      outro: 'De link werkt 24 uur. Heb je hier niet om gevraagd, negeer deze e-mail dan.',
    },
    reset: {
      subject: 'Stel je Blitzwit-wachtwoord opnieuw in',
      intro: 'Hoi {name}! Iemand (hopelijk jij) heeft gevraagd je wachtwoord te resetten.',
      button: 'Nieuw wachtwoord kiezen',
      outro: 'De link werkt 1 uur. Heb je hier niet om gevraagd, dan blijft je wachtwoord hetzelfde.',
    },
    approval: {
      subject: 'Nieuw Blitzwit-account wacht op goedkeuring',
      intro: '{name} heeft zich aangemeld en wacht op je goedkeuring.',
      button: 'Gebruikers bekijken',
      outro: 'Je krijgt deze e-mail omdat nieuwe accounts door een beheerder moeten worden goedgekeurd.',
    },
    test: {
      subject: 'Testmail van Blitzwit',
      intro: 'Het werkt! Je Blitzwit-server kan e-mails versturen.',
      button: 'Blitzwit openen',
      outro: '',
    },
  },
  pl: {
    verify: {
      subject: 'Potwierdź swoje konto Blitzwit',
      intro: 'Cześć, {name}! Dotknij przycisku, aby potwierdzić adres e-mail i zacząć prowadzić quizy.',
      button: 'Potwierdź e-mail',
      outro: 'Link działa przez 24 godziny. Jeśli to nie Twoja rejestracja, zignoruj tę wiadomość.',
    },
    changeEmail: {
      subject: 'Potwierdź nowy adres e-mail',
      intro: 'Cześć, {name}! Dotknij przycisku, aby potwierdzić ten adres dla swojego konta Blitzwit.',
      button: 'Potwierdź e-mail',
      outro: 'Link działa przez 24 godziny. Jeśli to nie Twoja prośba, zignoruj tę wiadomość.',
    },
    reset: {
      subject: 'Zresetuj hasło do Blitzwit',
      intro: 'Cześć, {name}! Ktoś (mamy nadzieję, że Ty) poprosił o zresetowanie Twojego hasła.',
      button: 'Wybierz nowe hasło',
      outro: 'Link działa przez 1 godzinę. Jeśli to nie Twoja prośba, hasło się nie zmieni.',
    },
    approval: {
      subject: 'Nowe konto Blitzwit czeka na zatwierdzenie',
      intro: 'Nowe konto czeka na Twoje zatwierdzenie: {name}.',
      button: 'Zobacz użytkowników',
      outro: 'Dostajesz tę wiadomość, bo nowe konta musi zatwierdzić administrator.',
    },
    test: {
      subject: 'Testowy e-mail z Blitzwit',
      intro: 'Działa! Twój serwer Blitzwit może wysyłać e-maile.',
      button: 'Otwórz Blitzwit',
      outro: '',
    },
  },
  tr: {
    verify: {
      subject: 'Blitzwit hesabını onayla',
      intro: 'Merhaba {name}! E-posta adresini onaylamak ve quiz sunmaya başlamak için düğmeye dokun.',
      button: 'E-postayı onayla',
      outro: 'Bağlantı 24 saat geçerlidir. Kaydolmadıysan bu e-postayı dikkate alma.',
    },
    changeEmail: {
      subject: 'Yeni e-posta adresini onayla',
      intro: 'Merhaba {name}! Bu adresi Blitzwit hesabın için onaylamak üzere düğmeye dokun.',
      button: 'E-postayı onayla',
      outro: 'Bağlantı 24 saat geçerlidir. Bunu sen istemediysen bu e-postayı dikkate alma.',
    },
    reset: {
      subject: 'Blitzwit şifreni sıfırla',
      intro: 'Merhaba {name}! Biri (umarız sensindir) şifrenin sıfırlanmasını istedi.',
      button: 'Yeni şifre seç',
      outro: 'Bağlantı 1 saat geçerlidir. Bunu sen istemediysen şifren aynı kalır.',
    },
    approval: {
      subject: 'Yeni Blitzwit hesabı onay bekliyor',
      intro: '{name} kaydoldu ve onayını bekliyor.',
      button: 'Kullanıcıları incele',
      outro: 'Bu e-postayı, yeni hesapları bir yöneticinin onaylaması gerektiği için alıyorsun.',
    },
    test: {
      subject: 'Blitzwit deneme e-postası',
      intro: 'Çalışıyor! Blitzwit sunucun e-posta gönderebiliyor.',
      button: 'Blitzwit’i aç',
      outro: '',
    },
  },
};
