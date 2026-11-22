//export const API_BASE_URL = 'http://localhost:8000'; // для компа, переходим по этой ссылке в браузере
//export const API_BASE_URL = 'http://192.168.101.72:8000'; // для компа и для телефона, они должны быть в одной сети
//export const API_BASE_URL = 'https://brave-lands-stand.loca.lt';

// Прод берём из .env, локалка — fallback для разработки
export const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_URL || 'http://localhost:8000';

console.log('🌐 API_BASE_URL =', API_BASE_URL);