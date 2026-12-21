// Ψηφιακή Μεγάλη Γραμματεία — σημείο εκκίνησης. Εδώ δηλώνονται οι ενότητες της εφαρμογής (μία ανά αρχείο στο modules/).
// Για νέα ενότητα: δημιουργήστε modules/<όνομα>.js με module({...}) και προσθέστε το import παρακάτω.
import { start } from './core/app.js';
import { boot } from './core/connect.js';
import './modules/home.js';
import './modules/letters.js';
import './modules/decrees.js';
import './modules/decree-intent.js';
import './modules/intent-portal.js';
import './modules/decree-dress.js';
import './modules/members.js';
import './modules/epeteirida.js';
import './modules/provinces.js';
import './modules/lodges.js';
import './modules/directory.js';
import './modules/contacts.js';
import './modules/sgy.js';
import './modules/sgy-attendance.js';
import './modules/visits.js';
import './modules/declarations.js';
import './modules/gm-decisions.js';
import './modules/namedays.js';
import './modules/epeteirida-table.js';
import './modules/projects.js';
import './modules/database.js';
import './modules/settings.js';
import './modules/portal.js';
import './modules/lodge-portal.js';
import './modules/lodge-secretaries.js';
import './modules/lodge-officers.js';
import './modules/registry-audit.js';
import './modules/treasury.js';
import './modules/corfu-remind.js';
import './modules/claude-check.js';
import './modules/officers-notify.js';
import './modules/help.js';

await boot();
start();
