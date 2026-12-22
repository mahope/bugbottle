/**
 * Every string a reporter can see, in one shape, in several languages.
 *
 * `messages` are the status lines the hook and `bugbottle/ui` show after
 * something happens. `ui` are the labels the optional widget renders. Both are
 * plain objects: spread one and override what you like, or write your own
 * from scratch — the types tell you what is required.
 *
 *     import { da } from "bugbottle/locales";
 *     useBugReport({ endpoint, messages: da.messages });
 *     mountBugbottle({ endpoint, locale: { ...da, ui: { ...da.ui, title: "Hjælp os" } } });
 */
/**
 * The English status messages on their own, so the React hook can fall back
 * to them without carrying the widget labels of every locale in its bundle.
 */
export const enMessages = {
    empty: "Write a message first",
    screenshotTooLarge: "The picture is too large — sending without it",
    screenshotFailed: "The picture could not be taken — you can still send without it",
    sendFailed: "The report could not be sent",
    sent: "Thank you — the report is on its way",
    sentWithId: "Thank you — the report is on its way. Reference: {id}",
    queued: "Saved — it will be sent when you are back online",
};
/**
 * The longest reference a person could read out to a support desk and still
 * be found by. Longer than this and it is a body, not a reference.
 */
const MAX_REFERENCE_LENGTH = 64;
/**
 * The line a sent report is confirmed with, carrying the reference the server
 * gave it where the locale has a `{id}` to put.
 *
 * It lives beside the strings rather than in the state machine, because this
 * is the one place that knows what `{id}` means — and because the panel, which
 * keeps its own state, has to say the same sentence as the hook without
 * importing a state machine to get it.
 *
 * The id is the response body of somebody's endpoint, so it is whatever that
 * endpoint chose to send. A null byte is dropped rather than read out, and an
 * id too long to be a reference is left out rather than shown clipped: half a
 * reference finds nothing and still reads as though the real one is in hand.
 * So does a locale with no `sentWithId`, which is why that key is optional.
 */
export function sentLine(messages, id) {
    if (typeof id !== "string" || !messages.sentWithId)
        return messages.sent;
    const clean = id.replaceAll("\u0000", "").trim();
    if (clean.length === 0 || clean.length > MAX_REFERENCE_LENGTH)
        return messages.sent;
    return messages.sentWithId.replace("{id}", clean);
}
export const en = {
    code: "en",
    messages: enMessages,
    ui: {
        trigger: "Feedback",
        title: "Report a problem",
        intro: "Tell us what went wrong, or what you would like to see.",
        typeLabel: "Type of report",
        types: { bug: "Bug", idea: "Idea", other: "Other" },
        messageLabel: "What happened?",
        messagePlaceholder: "What is wrong, missing or confusing?",
        contactLabel: "How can we reach you?",
        contactHint: "Only used to answer this report.",
        contactRequired: "Please say how we can reach you",
        screenshot: "Attach a picture of this page",
        screenshotNote: "The picture shows this page as you see it now.",
        annotate: "Edit picture",
        annotateArea: "Drawing area. Drag to mark the picture with the chosen tool. Backspace undoes, Escape cancels the mark you are drawing and, with nothing being drawn, leaves the editor without keeping the marks.",
        toolLabel: "Drawing tool",
        toolRect: "Rectangle",
        toolArrow: "Arrow",
        toolBlur: "Blur",
        undo: "Undo",
        done: "Done",
        pickElement: "Point at the element",
        picking: "Click anything to attach it — Esc to stop",
        pickingAnnounce: "Pointing mode. Click any element on the page to attach it, or press Escape to stop.",
        pickingDone: "Pointing mode ended.",
        shotModeLabel: "Screenshot of",
        shotNone: "None",
        shotPage: "Whole page",
        shotArea: "Area",
        shotElement: "Element",
        areaInstructions: "Drag to select an area. Enter takes the visible page, Esc cancels.",
        capturing: "Taking the picture…",
        withoutScreenshot: "The picture could not be attached, so the report goes without it.",
        offline: "You are offline. What you wrote is still here, so send it when you are back online.",
        attached: "Attached",
        remove: "Remove",
        removeElement: "Remove {element}",
        send: "Send",
        sending: "Sending…",
        close: "Close",
        closeDialog: "Close the report panel",
        thanks: "Thank you. We have received your report.",
        openedByError: "Something went wrong on this page. Want to tell us what you were doing?",
    },
    email: {
        subject: "New report: {title}",
        intro: "A new report arrived from your application. The details are below.",
    },
};
export const da = {
    code: "da",
    messages: {
        empty: "Skriv en besked først",
        screenshotTooLarge: "Billedet er for stort. Rapporten sendes uden det.",
        screenshotFailed: "Billedet kunne ikke tages. Du kan stadig sende uden.",
        sendFailed: "Rapporten kunne ikke sendes",
        sent: "Tak. Rapporten er sendt.",
        sentWithId: "Tak. Rapporten er sendt. Dit nummer: {id}",
        queued: "Gemt. Den bliver sendt, når du er online igen.",
    },
    ui: {
        trigger: "Feedback",
        title: "Meld et problem",
        intro: "Fortæl os hvad der gik galt, eller hvad du savner.",
        typeLabel: "Type rapport",
        types: { bug: "Fejl", idea: "Idé", other: "Andet" },
        messageLabel: "Hvad skete der?",
        messagePlaceholder: "Hvad er galt, mangler eller er forvirrende?",
        contactLabel: "Hvordan kan vi kontakte dig?",
        contactHint: "Bruges kun til at svare på denne rapport.",
        contactRequired: "Skriv, hvordan vi kan kontakte dig",
        screenshot: "Vedhæft et billede af denne side",
        screenshotNote: "Billedet viser siden som du ser den nu.",
        annotate: "Rediger billedet",
        annotateArea: "Tegneområde. Træk for at markere billedet med det valgte værktøj. Backspace fortryder, Esc annullerer den markering, du er i gang med, og forlader editoren uden at beholde markeringerne, når du ikke er ved at tegne.",
        toolLabel: "Tegneværktøj",
        toolRect: "Rektangel",
        toolArrow: "Pil",
        toolBlur: "Slør",
        undo: "Fortryd",
        done: "Færdig",
        pickElement: "Peg på elementet",
        picking: "Klik på det, der skal vedhæftes. Esc stopper.",
        pickingAnnounce: "Pegetilstand. Klik på et element på siden for at vedhæfte det, eller tryk på Esc for at stoppe.",
        pickingDone: "Pegetilstand er slut.",
        shotModeLabel: "Skærmbillede af",
        shotNone: "Intet",
        shotPage: "Hele siden",
        shotArea: "Område",
        shotElement: "Element",
        areaInstructions: "Træk for at markere et område. Enter tager den synlige side, Esc annullerer.",
        capturing: "Tager billedet…",
        withoutScreenshot: "Billedet kunne ikke vedhæftes, så rapporten er uden billede.",
        offline: "Du er offline. Din tekst er her stadig, så send den, når du er online igen.",
        attached: "Vedhæftet",
        remove: "Fjern",
        removeElement: "Fjern {element}",
        send: "Send",
        sending: "Sender…",
        close: "Luk",
        closeDialog: "Luk rapportpanelet",
        thanks: "Tak. Vi har modtaget din rapport.",
        openedByError: "Noget gik galt på denne side. Vil du fortælle os, hvad du var i gang med?",
    },
    email: {
        subject: "Ny rapport: {title}",
        intro: "Der er kommet en ny rapport fra din applikation. Detaljerne står nedenfor.",
    },
};
export const sv = {
    code: "sv",
    messages: {
        empty: "Skriv ett meddelande först",
        screenshotTooLarge: "Bilden är för stor — skickar utan den",
        screenshotFailed: "Bilden kunde inte tas — du kan ändå skicka utan",
        sendFailed: "Rapporten kunde inte skickas",
        sent: "Tack — rapporten är på väg",
        sentWithId: "Tack — rapporten är på väg. Rapportnummer: {id}",
        queued: "Sparad — den skickas när du är online igen",
    },
    ui: {
        trigger: "Feedback",
        title: "Rapportera ett problem",
        intro: "Berätta vad som gick fel, eller vad du saknar.",
        typeLabel: "Typ av rapport",
        types: { bug: "Fel", idea: "Idé", other: "Annat" },
        messageLabel: "Vad hände?",
        messagePlaceholder: "Vad är fel, saknas eller är förvirrande?",
        contactLabel: "Hur kan vi nå dig?",
        contactHint: "Används bara för att svara på den här rapporten.",
        contactRequired: "Skriv hur vi kan nå dig",
        screenshot: "Bifoga en bild av den här sidan",
        screenshotNote: "Bilden visar sidan som du ser den nu.",
        annotate: "Redigera bilden",
        annotateArea: "Ritområde. Dra för att markera bilden med det valda verktyget. Backsteg ångrar, Esc avbryter markeringen du håller på med och lämnar redigeraren utan att behålla markeringarna när inget ritas.",
        toolLabel: "Ritverktyg",
        toolRect: "Rektangel",
        toolArrow: "Pil",
        toolBlur: "Oskärpa",
        undo: "Ångra",
        done: "Klar",
        pickElement: "Peka på elementet",
        picking: "Klicka på det som ska bifogas — Esc för att avbryta",
        pickingAnnounce: "Pekläge. Klicka på ett element på sidan för att bifoga det, eller tryck på Esc för att avbryta.",
        pickingDone: "Pekläget är avslutat.",
        shotModeLabel: "Skärmbild av",
        shotNone: "Ingen",
        shotPage: "Hela sidan",
        shotArea: "Område",
        shotElement: "Element",
        areaInstructions: "Dra för att markera ett område. Enter tar den synliga sidan, Esc avbryter.",
        capturing: "Tar bilden…",
        withoutScreenshot: "Bilden kunde inte bifogas, så rapporten är utan bild.",
        offline: "Du är offline. Din text finns kvar här, så skicka den när du är online igen.",
        attached: "Bifogat",
        remove: "Ta bort",
        removeElement: "Ta bort {element}",
        send: "Skicka",
        sending: "Skickar…",
        close: "Stäng",
        closeDialog: "Stäng rapportpanelen",
        thanks: "Tack. Vi har tagit emot din rapport.",
        openedByError: "Något gick fel på den här sidan. Vill du berätta vad du höll på med?",
    },
    email: {
        subject: "Ny rapport: {title}",
        intro: "En ny rapport har kommit från din applikation. Detaljerna står nedan.",
    },
};
export const nb = {
    code: "nb",
    messages: {
        empty: "Skriv en melding først",
        screenshotTooLarge: "Bildet er for stort — sender uten det",
        screenshotFailed: "Bildet kunne ikke tas — du kan fortsatt sende uten",
        sendFailed: "Rapporten kunne ikke sendes",
        sent: "Takk — rapporten er på vei",
        sentWithId: "Takk — rapporten er på vei. Rapportnummer: {id}",
        queued: "Lagret — den blir sendt når du er tilkoblet igjen",
    },
    ui: {
        trigger: "Tilbakemelding",
        title: "Meld et problem",
        intro: "Fortell oss hva som gikk galt, eller hva du savner.",
        typeLabel: "Type rapport",
        types: { bug: "Feil", idea: "Idé", other: "Annet" },
        messageLabel: "Hva skjedde?",
        messagePlaceholder: "Hva er galt, mangler eller er forvirrende?",
        contactLabel: "Hvordan kan vi nå deg?",
        contactHint: "Brukes bare til å svare på denne rapporten.",
        contactRequired: "Skriv hvordan vi kan nå deg",
        screenshot: "Legg ved et bilde av denne siden",
        screenshotNote: "Bildet viser siden slik du ser den nå.",
        annotate: "Rediger bildet",
        annotateArea: "Tegneområde. Dra for å markere bildet med det valgte verktøyet. Rettetast angrer, Esc avbryter markeringen du holder på med og forlater redigeringen uten å beholde markeringene når ingenting tegnes.",
        toolLabel: "Tegneverktøy",
        toolRect: "Rektangel",
        toolArrow: "Pil",
        toolBlur: "Uskarphet",
        undo: "Angre",
        done: "Ferdig",
        pickElement: "Pek på elementet",
        picking: "Klikk på det som skal legges ved — Esc for å avbryte",
        pickingAnnounce: "Pekemodus. Klikk på et element på siden for å legge det ved, eller trykk Esc for å avbryte.",
        pickingDone: "Pekemodus er avsluttet.",
        shotModeLabel: "Skjermbilde av",
        shotNone: "Ingen",
        shotPage: "Hele siden",
        shotArea: "Område",
        shotElement: "Element",
        areaInstructions: "Dra for å markere et område. Enter tar den synlige siden, Esc avbryter.",
        capturing: "Tar bildet…",
        withoutScreenshot: "Bildet kunne ikke legges ved, så rapporten er uten bilde.",
        offline: "Du er frakoblet. Teksten din er fortsatt her, så send den når du er tilkoblet igjen.",
        attached: "Vedlagt",
        remove: "Fjern",
        removeElement: "Fjern {element}",
        send: "Send",
        sending: "Sender…",
        close: "Lukk",
        closeDialog: "Lukk rapportpanelet",
        thanks: "Takk. Vi har mottatt rapporten din.",
        openedByError: "Noe gikk galt på denne siden. Vil du fortelle oss hva du holdt på med?",
    },
    email: {
        subject: "Ny rapport: {title}",
        intro: "Det har kommet en ny rapport fra applikasjonen din. Detaljene står nedenfor.",
    },
};
export const de = {
    code: "de",
    messages: {
        empty: "Bitte zuerst eine Nachricht schreiben",
        screenshotTooLarge: "Das Bild ist zu groß — wird ohne Bild gesendet",
        screenshotFailed: "Das Bild konnte nicht aufgenommen werden — Senden ohne Bild ist möglich",
        sendFailed: "Die Meldung konnte nicht gesendet werden",
        sent: "Danke — die Meldung ist unterwegs",
        sentWithId: "Danke — die Meldung ist unterwegs. Referenz: {id}",
        queued: "Gespeichert — sie wird gesendet, sobald Sie wieder online sind",
    },
    ui: {
        trigger: "Feedback",
        title: "Problem melden",
        intro: "Sagen Sie uns, was schiefging oder was Ihnen fehlt.",
        typeLabel: "Art der Meldung",
        types: { bug: "Fehler", idea: "Idee", other: "Sonstiges" },
        messageLabel: "Was ist passiert?",
        messagePlaceholder: "Was ist falsch, fehlt oder ist verwirrend?",
        contactLabel: "Wie können wir Sie erreichen?",
        contactHint: "Wird nur verwendet, um auf diese Meldung zu antworten.",
        contactRequired: "Bitte geben Sie an, wie wir Sie erreichen können",
        screenshot: "Bild dieser Seite anhängen",
        screenshotNote: "Das Bild zeigt diese Seite so, wie Sie sie jetzt sehen.",
        annotate: "Bild bearbeiten",
        annotateArea: "Zeichenfläche. Ziehen Sie, um das Bild mit dem gewählten Werkzeug zu markieren. Die Rücktaste macht rückgängig, Esc bricht die begonnene Markierung ab und verlässt den Editor, ohne die Markierungen zu behalten, wenn gerade nichts gezeichnet wird.",
        toolLabel: "Zeichenwerkzeug",
        toolRect: "Rechteck",
        toolArrow: "Pfeil",
        toolBlur: "Weichzeichnen",
        undo: "Rückgängig",
        done: "Fertig",
        pickElement: "Auf das Element zeigen",
        picking: "Klicken Sie auf das Element — Esc zum Abbrechen",
        pickingAnnounce: "Zeigemodus. Klicken Sie auf ein Element der Seite, um es anzuhängen, oder drücken Sie Esc zum Abbrechen.",
        pickingDone: "Zeigemodus beendet.",
        shotModeLabel: "Screenshot von",
        shotNone: "Keins",
        shotPage: "Ganze Seite",
        shotArea: "Bereich",
        shotElement: "Element",
        areaInstructions: "Ziehen Sie, um einen Bereich zu markieren. Enter nimmt die sichtbare Seite, Esc bricht ab.",
        capturing: "Bild wird aufgenommen…",
        withoutScreenshot: "Das Bild konnte nicht angehängt werden, die Meldung ist daher ohne Bild.",
        offline: "Sie sind offline. Ihr Text bleibt hier stehen. Senden Sie ihn, sobald Sie wieder online sind.",
        attached: "Angehängt",
        remove: "Entfernen",
        removeElement: "{element} entfernen",
        send: "Senden",
        sending: "Wird gesendet…",
        close: "Schließen",
        closeDialog: "Meldungsfenster schließen",
        thanks: "Danke. Wir haben Ihre Meldung erhalten.",
        openedByError: "Auf dieser Seite ist etwas schiefgegangen. Möchten Sie uns sagen, was Sie gerade getan haben?",
    },
    email: {
        subject: "Neue Meldung: {title}",
        intro: "Aus Ihrer Anwendung ist eine neue Meldung eingegangen. Die Einzelheiten stehen unten.",
    },
};
export const nl = {
    code: "nl",
    messages: {
        empty: "Schrijf eerst een bericht",
        screenshotTooLarge: "De afbeelding is te groot — wordt zonder verzonden",
        screenshotFailed: "De afbeelding kon niet worden gemaakt — je kunt zonder verzenden",
        sendFailed: "De melding kon niet worden verzonden",
        sent: "Bedankt — de melding is onderweg",
        sentWithId: "Bedankt — de melding is onderweg. Referentie: {id}",
        queued: "Opgeslagen — de melding wordt verzonden zodra u weer online bent",
    },
    ui: {
        trigger: "Feedback",
        title: "Probleem melden",
        intro: "Vertel ons wat er misging, of wat je mist.",
        typeLabel: "Soort melding",
        types: { bug: "Fout", idea: "Idee", other: "Anders" },
        messageLabel: "Wat gebeurde er?",
        messagePlaceholder: "Wat is er mis, ontbreekt of is verwarrend?",
        contactLabel: "Hoe kunnen we je bereiken?",
        contactHint: "Wordt alleen gebruikt om op deze melding te reageren.",
        contactRequired: "Geef aan hoe we je kunnen bereiken",
        screenshot: "Een afbeelding van deze pagina bijvoegen",
        screenshotNote: "De afbeelding toont deze pagina zoals je die nu ziet.",
        annotate: "Afbeelding bewerken",
        annotateArea: "Tekengebied. Sleep om de afbeelding te markeren met het gekozen gereedschap. Backspace maakt ongedaan, Esc annuleert de markering waar je mee bezig bent en verlaat de editor zonder de markeringen te bewaren als er niets wordt getekend.",
        toolLabel: "Tekengereedschap",
        toolRect: "Rechthoek",
        toolArrow: "Pijl",
        toolBlur: "Vervagen",
        undo: "Ongedaan maken",
        done: "Klaar",
        pickElement: "Wijs het element aan",
        picking: "Klik op wat je wilt bijvoegen — Esc om te stoppen",
        pickingAnnounce: "Aanwijsmodus. Klik op een element op de pagina om het bij te voegen, of druk op Esc om te stoppen.",
        pickingDone: "Aanwijsmodus beëindigd.",
        shotModeLabel: "Screenshot van",
        shotNone: "Geen",
        shotPage: "Hele pagina",
        shotArea: "Gebied",
        shotElement: "Element",
        areaInstructions: "Sleep om een gebied te selecteren. Enter neemt de zichtbare pagina, Esc annuleert.",
        capturing: "Afbeelding wordt gemaakt…",
        withoutScreenshot: "De afbeelding kon niet worden bijgevoegd, dus de melding is zonder afbeelding.",
        offline: "Je bent offline. Je tekst staat hier nog. Verzend hem zodra je weer online bent.",
        attached: "Bijgevoegd",
        remove: "Verwijderen",
        removeElement: "{element} verwijderen",
        send: "Verzenden",
        sending: "Verzenden…",
        close: "Sluiten",
        closeDialog: "Meldingsvenster sluiten",
        thanks: "Bedankt. We hebben je melding ontvangen.",
        openedByError: "Er ging iets mis op deze pagina. Wil je ons vertellen wat je aan het doen was?",
    },
    email: {
        subject: "Nieuwe melding: {title}",
        intro: "Er is een nieuwe melding uit je applicatie binnengekomen. De details staan hieronder.",
    },
};
export const fr = {
    code: "fr",
    messages: {
        empty: "Écrivez d'abord un message",
        screenshotTooLarge: "L'image est trop grande — envoi sans image",
        screenshotFailed: "L'image n'a pas pu être prise — vous pouvez envoyer sans",
        sendFailed: "Le signalement n'a pas pu être envoyé",
        sent: "Merci — le signalement est en route",
        sentWithId: "Merci — le signalement est en route. Référence : {id}",
        queued: "Enregistré — il sera envoyé dès votre retour en ligne",
    },
    ui: {
        trigger: "Commentaires",
        title: "Signaler un problème",
        intro: "Dites-nous ce qui n'a pas fonctionné, ou ce qui vous manque.",
        typeLabel: "Type de signalement",
        types: { bug: "Bug", idea: "Idée", other: "Autre" },
        messageLabel: "Que s'est-il passé ?",
        messagePlaceholder: "Qu'est-ce qui est faux, manquant ou déroutant ?",
        contactLabel: "Comment pouvons-nous vous joindre ?",
        contactHint: "Utilisé uniquement pour répondre à ce signalement.",
        contactRequired: "Indiquez comment nous pouvons vous joindre",
        screenshot: "Joindre une image de cette page",
        screenshotNote: "L'image montre cette page telle que vous la voyez.",
        annotate: "Modifier l'image",
        annotateArea: "Zone de dessin. Faites glisser pour marquer l'image avec l'outil choisi. La touche Retour arrière annule, Échap abandonne la marque en cours et, quand rien n'est en cours, quitte l'éditeur sans conserver les marques.",
        toolLabel: "Outil de dessin",
        toolRect: "Rectangle",
        toolArrow: "Flèche",
        toolBlur: "Flou",
        undo: "Annuler la marque",
        done: "Terminé",
        pickElement: "Désigner l'élément",
        picking: "Cliquez sur l'élément à joindre — Échap pour arrêter",
        pickingAnnounce: "Mode désignation. Cliquez sur un élément de la page pour le joindre, ou appuyez sur Échap pour arrêter.",
        pickingDone: "Mode désignation terminé.",
        shotModeLabel: "Capture de",
        shotNone: "Aucune",
        shotPage: "Page entière",
        shotArea: "Zone",
        shotElement: "Élément",
        areaInstructions: "Faites glisser pour sélectionner une zone. Entrée prend la page visible, Échap annule.",
        capturing: "Capture de l'image…",
        withoutScreenshot: "L'image n'a pas pu être jointe, le signalement est donc sans image.",
        offline: "Vous êtes hors ligne. Votre texte est toujours ici : envoyez-le dès votre retour en ligne.",
        attached: "Joint",
        remove: "Retirer",
        removeElement: "Retirer {element}",
        send: "Envoyer",
        sending: "Envoi…",
        close: "Fermer",
        closeDialog: "Fermer le panneau de signalement",
        thanks: "Merci. Nous avons bien reçu votre signalement.",
        openedByError: "Quelque chose s'est mal passé sur cette page. Voulez-vous nous dire ce que vous faisiez ?",
    },
    email: {
        subject: "Nouveau signalement : {title}",
        intro: "Un nouveau signalement est arrivé depuis votre application. Les détails sont ci-dessous.",
    },
};
export const es = {
    code: "es",
    messages: {
        empty: "Escribe un mensaje primero",
        screenshotTooLarge: "La imagen es demasiado grande — se envía sin ella",
        screenshotFailed: "No se pudo tomar la imagen — puedes enviar sin ella",
        sendFailed: "No se pudo enviar el informe",
        sent: "Gracias — el informe está en camino",
        sentWithId: "Gracias — el informe está en camino. Referencia: {id}",
        queued: "Guardado — se enviará cuando vuelvas a estar en línea",
    },
    ui: {
        trigger: "Comentarios",
        title: "Informar de un problema",
        intro: "Cuéntanos qué salió mal o qué echas en falta.",
        typeLabel: "Tipo de informe",
        types: { bug: "Error", idea: "Idea", other: "Otro" },
        messageLabel: "¿Qué ha pasado?",
        messagePlaceholder: "¿Qué está mal, falta o resulta confuso?",
        contactLabel: "¿Cómo podemos contactarte?",
        contactHint: "Solo se usa para responder a este informe.",
        contactRequired: "Indica cómo podemos contactarte",
        screenshot: "Adjuntar una imagen de esta página",
        screenshotNote: "La imagen muestra esta página tal como la ves ahora.",
        annotate: "Editar la imagen",
        annotateArea: "Área de dibujo. Arrastra para marcar la imagen con la herramienta elegida. Retroceso deshace, Esc cancela la marca que estás haciendo y, cuando no estás dibujando, sale del editor sin conservar las marcas.",
        toolLabel: "Herramienta de dibujo",
        toolRect: "Rectángulo",
        toolArrow: "Flecha",
        toolBlur: "Desenfoque",
        undo: "Deshacer",
        done: "Hecho",
        pickElement: "Señalar el elemento",
        picking: "Haz clic en lo que quieras adjuntar — Esc para cancelar",
        pickingAnnounce: "Modo de señalar. Haz clic en un elemento de la página para adjuntarlo, o pulsa Esc para cancelar.",
        pickingDone: "Modo de señalar finalizado.",
        shotModeLabel: "Captura de",
        shotNone: "Ninguna",
        shotPage: "Página entera",
        shotArea: "Zona",
        shotElement: "Elemento",
        areaInstructions: "Arrastra para seleccionar una zona. Intro toma la página visible, Esc cancela.",
        capturing: "Tomando la imagen…",
        withoutScreenshot: "No se pudo adjuntar la imagen, así que el informe va sin ella.",
        offline: "No tienes conexión. Tu texto sigue aquí: envíalo cuando vuelvas a estar en línea.",
        attached: "Adjunto",
        remove: "Quitar",
        removeElement: "Quitar {element}",
        send: "Enviar",
        sending: "Enviando…",
        close: "Cerrar",
        closeDialog: "Cerrar el panel de informes",
        thanks: "Gracias. Hemos recibido tu informe.",
        openedByError: "Algo ha ido mal en esta página. ¿Quieres contarnos qué estabas haciendo?",
    },
    email: {
        subject: "Nuevo informe: {title}",
        intro: "Ha llegado un nuevo informe desde tu aplicación. Los detalles están abajo.",
    },
};
/** Every bundled locale, keyed by code. */
export const locales = { en, da, sv, nb, de, nl, fr, es };
/**
 * Picks a locale for a language tag — `"da-DK"` gives Danish, an unknown tag
 * gives the fallback. Pass `navigator.language` to follow the browser.
 *
 * `from` is the map to look in, the eight bundled ones by default. Merge
 * `bugbottle/locales-extra` into it to reach the five optional languages
 * without every site paying for them:
 *
 *     resolveLocale(navigator.language, en, { ...locales, ...localesExtra });
 *
 * A region is dropped when the full tag is not in the map, so `"pt-BR"` finds
 * `pt` there and English here.
 */
export function resolveLocale(tag, fallback = en, from = locales) {
    if (!tag)
        return fallback;
    const lower = tag.toLowerCase();
    // `Object.hasOwn` rather than a bare bracket read: the tag is usually
    // `navigator.language`, but it is just as often a `?lang=` off the URL, and
    // a plain lookup answers `__proto__` with `Object.prototype` and
    // `constructor` with a function. Neither is a `Locale`, and the panel throws
    // on `locale.ui.title` at mount instead of falling back to English.
    const named = (key) => Object.hasOwn(from, key) ? from[key] : undefined;
    return named(lower) ?? named(lower.split("-")[0] ?? "") ?? fallback;
}
//# sourceMappingURL=locales.js.map