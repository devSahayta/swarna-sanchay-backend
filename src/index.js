import { app } from './app.js';
import { config } from './config.js';

app.listen(config.port, () => console.log(`Swarna Sanchay API on port ${config.port}, OTP delivery: ${config.otpDelivery}`));
