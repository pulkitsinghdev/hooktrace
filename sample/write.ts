export const write = "INSERT INTO credits(id,units) VALUES (?,1) ON CONFLICT(id) DO NOTHING"
