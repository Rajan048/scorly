import mongoose from 'mongoose';
import type { TransactionRunner } from './types.js';

export const mongooseTransactionRunner: TransactionRunner = (fn) =>
  mongoose.connection.transaction((session) => fn(session));
