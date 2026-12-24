# Reminders come from tables in PostgreSQL, one message a day for each person

- Status: accepted
- Decided by: captain

A worker looks every 30 seconds for messages that are due, takes each one with a lease and sends it. Each person gets at most one summary for each channel and day, for all their homes.

## Why

- The unique key (person, channel, day) makes a second message impossible in the table, even when the worker runs twice.
- No provider can promise "exactly once" after a crash. For email a repeated key solves it. Telegram has no such key, so in the worst case one message comes twice, which is better than a missed bill.
- One summary is kinder than ten messages and fits a free email plan.
- We killed one of three workers during a test with 3,000 messages. None went out twice, and the 16 that were in the air were found and marked.

## What we rejected

- **pg-boss or Redis with a queue.** A queue answers "which job next". We also need "which reminder days were covered", and that needs our own tables anyway.
- **One job stored for each future reminder.** Every change of a date would have to find and replace them.

## What would make us reopen this

Sending the messages of one morning takes longer than ten minutes.
