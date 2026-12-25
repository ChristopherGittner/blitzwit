import type { Lang } from '../shared/langs.js';

/** What the bots of a test game write where there is no right answer. They don't know the topic, so it has to fit anywhere. */
interface BotTexts {
  /** Word clouds: single words. */
  words: string[];
  /** Open-ended questions: short sentences. */
  opinions: string[];
  /** Brainstorms. */
  ideas: string[];
}

export const BOT_TEXTS: Record<Lang, BotTexts> = {
  en: {
    words: ['Fun', 'Team', 'Coffee', 'Music', 'Ideas', 'Pizza', 'Future'],
    opinions: ['I love it!', 'Could be shorter.', 'More of this, please.', 'I need to think about that.', 'Great question!', 'No idea, but it sounds good.', 'It works well for me.'],
    ideas: ['Order pizza', 'Play more music', 'Go outside', 'Start earlier', 'Take more breaks', 'Mix the teams', 'Ask everyone', 'Keep it simple', 'Try it for a week'],
  },
  de: {
    words: ['Spaß', 'Team', 'Kaffee', 'Musik', 'Ideen', 'Pizza', 'Zukunft'],
    opinions: ['Finde ich super!', 'Könnte kürzer sein.', 'Bitte mehr davon.', 'Da muss ich erst nachdenken.', 'Gute Frage!', 'Keine Ahnung, klingt aber gut.', 'Für mich passt das.'],
    ideas: ['Pizza bestellen', 'Mehr Musik spielen', 'Nach draußen gehen', 'Früher anfangen', 'Mehr Pausen machen', 'Teams mischen', 'Alle fragen', 'Einfach halten', 'Eine Woche ausprobieren'],
  },
  es: {
    words: ['Diversión', 'Equipo', 'Café', 'Música', 'Ideas', 'Pizza', 'Futuro'],
    opinions: ['¡Me encanta!', 'Podría ser más corto.', 'Más de esto, por favor.', 'Tengo que pensarlo.', '¡Buena pregunta!', 'Ni idea, pero suena bien.', 'A mí me funciona.'],
    ideas: ['Pedir pizza', 'Poner más música', 'Salir al aire libre', 'Empezar antes', 'Hacer más pausas', 'Mezclar los equipos', 'Preguntar a todos', 'Hacerlo sencillo', 'Probarlo una semana'],
  },
  fr: {
    words: ['Plaisir', 'Équipe', 'Café', 'Musique', 'Idées', 'Pizza', 'Avenir'],
    opinions: ["J'adore !", 'Ça pourrait être plus court.', "Encore, s'il vous plaît.", 'Je dois y réfléchir.', 'Bonne question !', 'Aucune idée, mais ça sonne bien.', 'Ça me convient.'],
    ideas: ['Commander une pizza', 'Mettre plus de musique', 'Sortir un peu', 'Commencer plus tôt', 'Faire plus de pauses', 'Mélanger les équipes', 'Demander à tout le monde', 'Rester simple', 'Essayer une semaine'],
  },
  it: {
    words: ['Divertimento', 'Squadra', 'Caffè', 'Musica', 'Idee', 'Pizza', 'Futuro'],
    opinions: ['Mi piace tantissimo!', 'Potrebbe essere più breve.', 'Ancora, per favore.', 'Devo pensarci.', 'Bella domanda!', 'Non ne ho idea, ma suona bene.', 'Per me va bene.'],
    ideas: ['Ordinare la pizza', 'Mettere più musica', "Uscire all'aperto", 'Iniziare prima', 'Fare più pause', 'Mescolare le squadre', 'Chiedere a tutti', 'Restare semplici', 'Provare per una settimana'],
  },
  pt: {
    words: ['Diversão', 'Equipe', 'Café', 'Música', 'Ideias', 'Pizza', 'Futuro'],
    opinions: ['Adorei!', 'Podia ser mais curto.', 'Quero mais disso.', 'Preciso pensar um pouco.', 'Boa pergunta!', 'Não faço ideia, mas parece bom.', 'Para mim funciona.'],
    ideas: ['Pedir pizza', 'Tocar mais música', 'Ir ao ar livre', 'Começar mais cedo', 'Fazer mais pausas', 'Misturar as equipes', 'Perguntar a todos', 'Manter simples', 'Testar por uma semana'],
  },
  nl: {
    words: ['Plezier', 'Team', 'Koffie', 'Muziek', 'Ideeën', 'Pizza', 'Toekomst'],
    opinions: ['Geweldig!', 'Mag wel korter.', 'Meer hiervan, graag.', 'Daar moet ik over nadenken.', 'Goede vraag!', 'Geen idee, maar het klinkt goed.', 'Voor mij werkt het.'],
    ideas: ['Pizza bestellen', 'Meer muziek draaien', 'Naar buiten gaan', 'Eerder beginnen', 'Meer pauzes nemen', 'Teams mixen', 'Iedereen vragen', 'Simpel houden', 'Een week proberen'],
  },
  pl: {
    words: ['Zabawa', 'Zespół', 'Kawa', 'Muzyka', 'Pomysły', 'Pizza', 'Przyszłość'],
    opinions: ['Uwielbiam to!', 'Mogłoby być krócej.', 'Poproszę więcej.', 'Muszę się zastanowić.', 'Dobre pytanie!', 'Nie mam pojęcia, ale brzmi dobrze.', 'Mnie to pasuje.'],
    ideas: ['Zamówić pizzę', 'Puścić więcej muzyki', 'Wyjść na dwór', 'Zacząć wcześniej', 'Robić więcej przerw', 'Wymieszać zespoły', 'Zapytać wszystkich', 'Nie komplikować', 'Spróbować przez tydzień'],
  },
  tr: {
    words: ['Eğlence', 'Takım', 'Kahve', 'Müzik', 'Fikirler', 'Pizza', 'Gelecek'],
    opinions: ['Bayıldım!', 'Daha kısa olabilir.', 'Bundan daha çok lütfen.', 'Biraz düşünmem lazım.', 'Güzel soru!', 'Hiç bilmiyorum ama kulağa hoş geliyor.', 'Bana uyar.'],
    ideas: ['Pizza söylemek', 'Daha çok müzik çalmak', 'Dışarı çıkmak', 'Daha erken başlamak', 'Daha çok mola vermek', 'Takımları karıştırmak', 'Herkese sormak', 'Basit tutmak', 'Bir hafta denemek'],
  },
};
