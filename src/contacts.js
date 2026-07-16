// Simple contacts store. Replace with a real database or your phone's
// contacts API (e.g. Google Contacts API) later.

const contacts = {
  mummy: "+91xxxxxxxxxx",
  chirag: "+91xxxxxxxxxx",
  // add more contacts here, lowercase name -> E.164 phone number
};

function findContact(name) {
  const key = name.trim().toLowerCase();
  return contacts[key] || null;
}

module.exports = { findContact, contacts };
