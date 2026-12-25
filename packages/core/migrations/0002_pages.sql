-- JSON list of the pages to keep, in order, with turns and halves. NULL means the file is used as it is.
ALTER TABLE submissions ADD COLUMN pages TEXT;
