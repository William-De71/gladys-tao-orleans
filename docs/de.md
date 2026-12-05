# TAO Orléans

## Überblick

Diese Integration bringt das **TAO-Netz** in Gladys: die Trams A und B und die Busse von Orléans Métropole. Sie liefert die **nächsten Abfahrten, in Echtzeit korrigiert, mit ihrer Verspätung**, an den Haltestellen deiner Wahl (drei im Formular, bis zu 10 weitere per Schaltfläche), gefiltert nach Linie und Richtung. Jede Haltestelle wird zu einem Gerät, das du auf einem Dashboard anzeigen und in Szenen nutzen kannst.

Die Daten stammen aus den **offiziellen Open Data des TAO-Netzes**, veröffentlicht von Orléans Métropole unter der Licence Ouverte 2.0 (Etalab): kein Konto und kein Schlüssel. Der **Fahrplan** (GTFS) wird einmal am Tag erneut abgefragt, nur bei Änderungen heruntergeladen und von der Integration gespeichert. Die **Echtzeit** (GTFS-RT) des ganzen Netzes wird in **einer einzigen Anfrage für alle verfolgten Haltestellen** gelesen, standardmäßig jede Minute (alle 10 Minuten, wenn keine Haltestelle in der nächsten halben Stunde etwas ankündigt, nachts).

TAO liefert die **geschätzte Zeit seiner Trams und Busse** für den Rest des Tages: Diese Abfahrten haben ihre geschätzte Zeit und ihre Verspätung. Die anderen sind der **Fahrplan**, markiert mit „(Fahrplan)“. **Ausfallende Fahrten** und **nicht bediente Haltestellen** (Umleitungen) werden angezeigt; eine bereits durchgefahrene Tram oder ein Bus wird nicht mehr angekündigt, auch wenn sie zu früh war.

TAO veröffentlicht **keine Verkehrsmeldungen** in seinen Open Data (keine Störungen, Bauarbeiten oder angekündigten Umleitungen): Die Integration zeigt daher keine an. Die Störungsmeldungen bleiben auf [reseau-tao.fr](https://www.reseau-tao.fr/).

Dies ist eine **Cloud**-Integration: Sie kontaktiert `chouette.enroute.mobi` (Fahrplan) und `ara-api.enroute.mobi` (Echtzeit), die Open-Data-Plattform, die die Daten von TAO veröffentlicht. Nichts anderes verlässt dein Netzwerk.

## Voraussetzungen

- Gladys Assistant 5.3.0 oder neuer.
- Sonst nichts: Die Open Data von TAO brauchen weder Konto noch Schlüssel.

## Konfiguration

| Feld                | Was eintragen                                                                                                                |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Haltestelle 1, 2, 3 | Der Name der Haltestelle, wie er dort steht („République“, „Gare d'Orléans“), oder die Kennung eines Bahnsteigs („TREPUB1“). |
| Linie               | Nur diese Linie: „A“, „tram A“, „B“, „5“ oder „21“. Leer: alle Linien der Haltestelle.                                       |
| Richtung            | Nur die Ziele mit diesen Wörtern: „Jules Verne“, „Hôpital de La Source \| Zénith“. Leer: beide Richtungen.                   |
| Lesen der Echtzeit  | Alle 30 Sekunden, jede Minute, alle 2 Minuten oder alle 5 Minuten.                                                           |
| Sprache der Texte   | Namen der Geräte, Zusammenfassungen und Ausgaben der Szenen. Haltestellennamen und Ziele bleiben auf Französisch.            |

Eine Haltestelle fasst die Bahnsteige eines Namens an einem Ort zusammen: „Gare d'Orléans“ liefert beide Richtungen der Tram A und die Busse aller Steige („Quai C“ bis „Quai N“). Die Schaltfläche **Haltestelle suchen** liefert die Haltestellen mit einigen Wörtern, mit den Kennungen ihrer Bahnsteige und ihren Linien („De Gaulle [01001506, TGAULA1, TGAULA2, TGAULB1, TGAULB2] → A, B, 20“). Einige Wörter reichen, wenn nur eine Haltestelle sie enthält. **Verbindung testen** fragt den Fahrplan erneut ab und liest jede Haltestelle sofort.

Eine Linie wird wie auf dem Fahrzeug geschrieben: „A“ und „B“ („tram A“ geht auch), „1“ bis „7“, „11“ bis „25“, „40“ bis „66“, „N“ (die Nachtlinie). Schullinien bleiben erhalten.

Mehr Haltestellen als die drei des Formulars (Zuhause, Arbeit, Schule…): **Haltestelle hinzufügen** nimmt dieselben drei Felder — Haltestelle, Linie, Richtung — und verfolgt bis zu 10 weitere Haltestellen. **Haltestellen auflisten** zeigt alle verfolgten Haltestellen nummeriert; **Haltestelle entfernen** nimmt diese Nummer (oder den Namen). Die hinzugefügten Haltestellen werden in der Konfiguration von Gladys gespeichert, also auch in seinen Sicherungen.

## Verwendung

### Geräte

Lege im Tab **Entdecken** die gewünschten Geräte an: **TAO \<Haltestelle\>**, mit der nächsten Abfahrt als Text („A → Jules Verne · 3 Min. (+2 Min. Verspätung)“), der Wartezeit der nächsten und der folgenden Abfahrt (Minuten) und der Verspätung der nächsten (Minuten, nur veröffentlicht, wenn sie in Echtzeit verfolgt wird).

Nachts, ohne Abfahrt in den nächsten drei Stunden, liefert das Gerät die erste Abfahrt des Morgens.

### Dashboard-Widget

![Das Widget der TAO-Abfahrten an Gare d'Orléans (generierte Illustration, kein Screenshot)](https://raw.githubusercontent.com/William-De71/gladys-tao-orleans/main/docs/assets/widgets.de.png)

**TAO Abfahrten**: die nächsten Abfahrten einer Haltestelle, kompakt. Eine Zeile pro Linie und Ziel, mit den nächsten zwei Abfahrten, jede mit ihrer Einheit („2 Min. · 17 Min.“; die Uhrzeit ab einer Stunde Wartezeit: „23:55 · 00:05“). Eine Abfahrt eines anderen Tages nennt ihren Tag („morgen 05:30“) und wird dann allein angezeigt. Innerhalb der Stunde ausfallende Fahrten und nicht bediente Haltestellen werden angezeigt („7 Min. · entfällt 18:58 · 22 Min.“) und färben die Zeile orange, wie eine Verspätung ab 5 Minuten. Ist eine Zeile zu lang, fällt zuerst die übernächste Abfahrt weg, dann die Ausfälle: Die nächste Abfahrt bleibt immer. Die Einstellung **Angezeigte Fahrten** legt die Zahl der Zeilen fest. Wähle eine verfolgte Haltestelle oder gib in den Widget-Einstellungen eine beliebige Haltestelle (und eine Linie) ein. Mit **Mehrere Haltestellen** zeigt ein Widget mehrere Haltestellen-Geräte: Die einer Haltestelle werden unter ihrem Namen zusammengefasst; bei verschiedenen Haltestellen beginnt jede mit einer Zeile mit ihrem Namen.

### Szenen

Auslöser, einmal pro Änderung (die erste Lesung dient nur als Ausgangswert):

- **TAO: Abfahrt bald**: Eine Abfahrt einer verfolgten Haltestelle fährt in 2, 3, 5, 10, 15 oder 20 Minuten ab, gerechnet nach ihrer Echtzeit-Schätzung.
- **TAO: Abfahrt entfällt**: Eine Fahrt der nächsten Stunde an einer verfolgten Haltestelle entfällt oder bedient die Haltestelle nicht (Umleitung).

Jeder liefert einen fertigen Satz, `{{triggerEvent.data.summary}}`, und seine Werte (Linie, Ziel, Uhrzeit, Verspätung…). Die Aktion **TAO: nächste Abfahrten** liefert dieselbe Art von Werten, für eine Nachricht oder eine Bedingung.

Beispiele:

- Wenn die Tram A Richtung Jules Verne in 10 Minuten an République abfährt → die Flurlampe grün schalten.
- Wenn eine Abfahrt deiner Haltestelle entfällt → die Zusammenfassung vor dem Losgehen aufs Handy schicken.
- Jeden Werktag um 7:30 → die nächsten Abfahrten deiner Haltestelle lesen und vom Küchenlautsprecher ansagen lassen.

### Transport

Nur Cloud: Die Daten kommen aus dem Internet. Der Fahrplan einmal am Tag, die Echtzeit des ganzen Netzes in einer Anfrage.

## Fehlerbehebung

- **„Unbekannt oder mehrdeutig“**: Nutze **Haltestelle suchen** und kopiere den genauen Namen oder eine Bahnsteigkennung; für eine Linie ihren Namen wie auf dem Fahrzeug („A“, „B“, „5“, „21“).
- **„(Fahrplan)“ nach einer Abfahrt**: Die Fahrt wird nicht in Echtzeit verfolgt; die Uhrzeit ist die des Fahrplans.
- **Keine Abfahrt in der eingegebenen Richtung**: Die Ziele sind die letzten Haltestellen der Fahrten („Jules Verne“, „Hôpital de La Source“, „Clos du Hameau“, „Gare d'Orléans“); leere die Richtung, um alle zu sehen.
- **Keine Verkehrsmeldungen**: TAO veröffentlicht sie nicht in seinen Open Data; siehe reseau-tao.fr.
- **„Die Open Data von TAO antworten nicht“**: Die Integration versucht es bei jeder Lesung erneut; bis dahin kommen die Abfahrten aus dem gespeicherten Fahrplan.
- **Ein Problem melden**: Drücke **Diagnose** und kopiere die Zeilen, die mit „TAO diagnostic“ beginnen, aus dem Tab Protokolle in ein GitHub-Issue oder eine Antwort im Forum, mit den Versionen von Gladys und der Integration.
