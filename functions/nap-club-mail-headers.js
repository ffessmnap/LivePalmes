"use strict";
const contacts = require("./competition-mail-addresses");
const REPLY_NOTICE = "Pour contacter les responsables de la compétition, répondez à ce message.";

function replyOnly(kind) {
  return ["deadline_reminder", "club_recap", "club_recap_pdf"].includes(kind);
}

function headers(competition, kind) {
  const result = contacts.headers(competition, kind);
  if (!replyOnly(kind)) return result;
  return { cc: [], replyTo: result.replyTo, contactNotice: result.replyTo.length ? REPLY_NOTICE : "" };
}

module.exports = { headers, replyOnly, REPLY_NOTICE };
