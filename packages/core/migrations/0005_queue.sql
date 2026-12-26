-- Lets each page of the queue read only its own papers.
CREATE INDEX submissions_queue ON submissions (status, id);
