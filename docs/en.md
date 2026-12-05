# TAO Orléans

## Overview

This integration brings the **TAO network** into Gladys: the trams A and B and the buses of Orléans Métropole. It gives the **next departures, corrected in real time, with their delay**, at the stops you choose (three in the form, up to 10 more with a button), filtered by line and direction. Each stop becomes a device to show on a dashboard and to use in scenes.

The data come from the **official open data of the TAO network**, published by Orléans Métropole under the Licence Ouverte 2.0 (Etalab): no account and no key. The **timetable** (GTFS) is asked again once a day, downloaded only when it changed, and kept by the integration. The **real time** (GTFS-RT) of the whole network is read in **one single request for all the followed stops**, every minute by default (every 10 minutes when no stop announces anything in the next half hour, at night).

TAO gives the **estimated time of its trams and buses** for the rest of the day: those departures have their estimated time and their delay. The others are the **timetable**, marked "(timetable)". **Cancelled trips** and **stops not served** (diversions) are shown; a tram or bus that has already passed is no longer announced, even if it was early.

TAO publishes **no traffic messages** in its open data (no alerts, works or announced diversions): the integration therefore shows none. The disruption messages stay on [reseau-tao.fr](https://www.reseau-tao.fr/).

This is a **cloud** integration: it contacts `chouette.enroute.mobi` (timetable) and `ara-api.enroute.mobi` (real time), the open data platform that publishes the data of TAO. Nothing else leaves your network.

## Requirements

- Gladys Assistant 5.3.0 or later.
- Nothing else: the open data of TAO need no account and no key.

## Configuration

| Field                    | What to enter                                                                                                 |
| ------------------------ | ------------------------------------------------------------------------------------------------------------- |
| Stop 1, 2, 3             | The name of the stop as written on it ("République", "Gare d'Orléans") or the id of a platform ("TREPUB1").   |
| Line                     | Only this line: "A", "tram A", "B", "5" or "21". Empty: every line of the stop.                               |
| Direction                | Only the destinations holding these words: "Jules Verne", "Hôpital de La Source \| Zénith". Empty: both ways. |
| Reading of the real time | Every 30 seconds, every minute, every 2 minutes or every 5 minutes.                                           |
| Language of the texts    | Names of the devices, summaries and outputs of the scenes. Stop names and destinations stay in French.        |

A stop gathers the platforms of one name in one place: "Gare d'Orléans" gives both ways of tram A and the buses of every bay ("Quai C" to "Quai N"). The **Find a stop** button gives the stops holding a few words, with the ids of their platforms and their lines ("De Gaulle [01001506, TGAULA1, TGAULA2, TGAULB1, TGAULB2] → A, B, 20"). A few words are enough when only one stop holds them. **Test the connection** asks for the timetable again and reads each stop right away.

A line is written as on the vehicle: "A" and "B" ("tram A" works too), "1" to "7", "11" to "25", "40" to "66", "N" (the night line). School lines are kept.

More stops than the three of the form (home, work, school…): **Add a stop** takes the same three fields — stop, line, direction — and follows up to 10 more stops. **List the stops** shows every followed stop, numbered; **Remove a stop** takes that number (or the name). The added stops are kept in the configuration of Gladys, so in its backups.

## Usage

### Devices

In the **Discover** tab, create the devices you want: **TAO \<stop\>**, with the next departure as text ("A → Jules Verne · 3 min (+2 min late)"), the wait of the next departure and of the following one (minutes), and the delay of the next one (minutes, published only when it is followed in real time).

At night, without a departure in the next three hours, the device gives the first departure of the morning.

### Dashboard widget

![The TAO departures widget at Gare d'Orléans (generated illustration, not a screenshot)](https://raw.githubusercontent.com/William-De71/gladys-tao-orleans/main/docs/assets/widgets.en.png)

**TAO departures**: the next departures of a stop, compact. One row per line and destination, with its next two departures, each with its unit ("2 min · 17 min"; the time beyond an hour of waiting: "23:55 · 00:05"). A departure of another day gives its day ("tomorrow 05:30") and is then shown alone. Trips cancelled within the hour and stops not served are shown ("7 min · cancelled 18:58 · 22 min") and turn the row orange, like a delay of 5 minutes or more. When a row is too long, the departure after next goes first, then the cancellations: the next departure always stays. The **Trips shown** setting sets the number of rows. Choose a followed stop, or type any stop (and a line) in the widget settings. With **Several stops**, one widget shows several stop devices: those of one stop are merged under its name; for different stops, each stop starts with a row bearing its name.

### Scenes

Triggers, once per change (the first reading is only a baseline):

- **TAO: departure soon**: a departure of a followed stop leaves in 2, 3, 5, 10, 15 or 20 minutes, counted on its real-time estimate.
- **TAO: departure cancelled**: a trip of the next hour at a followed stop is cancelled, or does not serve the stop (diversion).

Each gives a ready-made sentence, `{{triggerEvent.data.summary}}`, and its values (line, destination, time, delay…). The **TAO: next departures** action returns the same kind of values, to put in a message or to test in a condition.

Examples:

- When tram A towards Jules Verne leaves République in 10 minutes → turn the hall lamp green.
- When a departure of your stop is cancelled → send the summary to your phone before you leave.
- Every weekday at 7:30 → read the next departures of your stop and have the kitchen speaker announce them.

### Transport

Cloud only: the data come from the internet. The timetable once a day, the real time of the whole network in one request.

## Troubleshooting

- **"Unknown or ambiguous"**: use **Find a stop**, then copy the exact name or a platform id; for a line, its name as on the vehicle ("A", "B", "5", "21").
- **"(timetable)" after a departure**: the trip is not followed in real time; the time is the one of the timetable.
- **No departure in the typed direction**: the destinations are the last stops of the trips ("Jules Verne", "Hôpital de La Source", "Clos du Hameau", "Gare d'Orléans"); empty the direction to see them all.
- **No traffic messages**: TAO does not publish them in its open data; see reseau-tao.fr.
- **"The open data of TAO do not answer"**: the integration tries again at each reading; meanwhile, the departures come from the timetable kept.
- **To report a problem**: press **Diagnostic**, then copy the lines starting with "TAO diagnostic" from the Logs tab into a GitHub issue or a forum reply, with the versions of Gladys and of the integration.
