import { processorModels as raised } from './models';
import { historicalModels } from './historical_models';

export const processorModels = { ...raised, ...historicalModels };
