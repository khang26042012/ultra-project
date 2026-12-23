// src/lib/aiTools.ts
// AI Function Calling Tools for AgriVision Ecosystem

export const plantVisionTool = {
  name: "segment_crop_lesion",
  description: "Khoanh vùng trên ảnh cây trồng. Chỉ nguồn mô hình có thể trả số đo; kết quả dự phòng chỉ chỉ ra vùng đổi màu hoặc từ chối, không chẩn đoán",
  parameters: {
    type: "object",
    properties: {
      imageBase64: {
        type: "string",
        description: "Ảnh base64 của người dùng (chuỗi base64 thuần hoặc data URL)",
      },
    },
    required: ["imageBase64"],
  },
};

export const SEGMENT_CROP_LESION_TOOL = {
  type: "function",
  function: plantVisionTool,
};
