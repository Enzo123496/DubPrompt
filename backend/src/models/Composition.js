import mongoose from "mongoose";

/**
 * Une composition = une recette sauvegardée, avec les styles (pads) qui l'ont produite.
 * `ownerId` la relie à son auteur, comme `Track` au TP2 : chacun ne voit que les siennes.
 */
const compositionSchema = new mongoose.Schema(
  {
    ownerId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    name: { type: String, required: true, trim: true, maxlength: 60 },
    prompts: [
      {
        _id: false,
        text: { type: String, required: true, maxlength: 200 },
        weight: { type: Number, min: 0, max: 1 },
      },
    ],
    // La recette est stockée telle quelle (type Mixed) : elle est validée
    // par sanitizeRecipe avant d'arriver ici.
    recipe: { type: Object, required: true },
  },
  {
    timestamps: true,
    toJSON: {
      // Même idée que toPublic() au TP : `id` au lieu de `_id`, pas de `__v`.
      transform: (_doc, ret) => {
        ret.id = String(ret._id);
        ret.ownerId = String(ret.ownerId);
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  },
);

// Accélère « les compositions de cet utilisateur, les plus récentes d'abord ».
compositionSchema.index({ ownerId: 1, updatedAt: -1 });

export const Composition = mongoose.model("Composition", compositionSchema);
